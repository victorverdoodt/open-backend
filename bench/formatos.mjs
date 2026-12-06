// Bancada de formatos com agente: o mesmo contrato em JSON, YAML, TOON e Open Backend, num arquivo ou num por conector.
// O agente (Claude Code, só com as ferramentas de arquivo: sem MCP, sem script) localiza, lê e altera o contrato; a
// correção lê os arquivos de volta para o modelo canônico (bench/modelo.mjs).
//
//   npm run bench:formatos -- [--modelo claude-haiku-5-5] [--formatos json,yaml,toon,ob] [--layouts um,varios]
//        [--tarefas localizar,ler,campo,endpoint,renomear,objeto] [--rodadas 2] [--paralelo 4] [--copias 6]
//        [--teto-usd 1] [--saida <pasta>] [--so-resumo]
//
// Precisa do Claude Code (`claude`) com login, ou ANTHROPIC_API_KEY no ambiente. Retomável: cada rodada grava
// `<tarefa>__<formato>-<layout>__<n>.json` na saída e a que já existe é pulada; é só rodar de novo depois de uma queda.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync, mkdtempSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { claudeBin, ENV_PASSA, medir, respostaFinal } from './claude.mjs'
import { corrigir, corpus, descricaoFormato, escrever, FORMATOS, LAYOUTS, tarefas } from './modelo.mjs'

const AQUI = fileURLToPath(new URL('.', import.meta.url))
const FERRAMENTAS = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(ls:*)', 'Bash(grep:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(wc:*)']
const BLOQUEADAS = ['WebSearch', 'WebFetch', 'Agent', 'Task', 'TodoWrite', 'PowerShell']

function gravar(pasta, arquivos) {
  for (const [p, t] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(pasta, p)), { recursive: true })
    writeFileSync(join(pasta, p), t)
  }
}

/** O que já foi gasto nesta saída (para o teto). */
function gasto(saida) {
  return readdirSync(saida)
    .filter((f) => f.endsWith('.json') && f.includes('__'))
    .reduce((s, f) => s + (JSON.parse(readFileSync(join(saida, f), 'utf8')).metricas?.custoUsd ?? 0), 0)
}

async function rodada({ tarefa, formato, layout, n, modelo, saida, copias, original, teto }) {
  const nome = `${tarefa}__${formato}-${layout}__${n}`
  const arquivo = join(saida, `${nome}.json`)
  if (existsSync(arquivo)) return
  if (gasto(saida) >= teto) return console.log(`${nome}: pulada (teto de US$ ${teto})`)
  const base = mkdtempSync(join(tmpdir(), 'open-backend-formato-'))
  const repo = join(base, 'repo')
  const arquivos = escrever(original, formato, layout)
  gravar(repo, arquivos)
  writeFileSync(join(base, 'mcp.json'), JSON.stringify({ mcpServers: {} }))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_PASSA.test(k)))
  const t = tarefas(copias)[tarefa]
  const prompt = `${descricaoFormato(formato, layout)}\n\n${t.pedido}`
  const argv = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', modelo, '--permission-mode', 'acceptEdits', '--allowedTools', FERRAMENTAS.join(','), '--disallowedTools', BLOQUEADAS.join(','), '--setting-sources', 'project', '--strict-mcp-config', '--mcp-config', join(base, 'mcp.json'), '--max-turns', '40']
  const inicio = Date.now()
  const out = await new Promise((ok, falha) => {
    const p = spawn(claudeBin(), argv, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let o = ''
    const limite = setTimeout(() => p.kill('SIGTERM'), 15 * 60_000)
    p.stdout.on('data', (d) => (o += d))
    p.stderr.on('data', () => {})
    p.on('error', (e) => (clearTimeout(limite), falha(new Error(`não achei o Claude Code (${claudeBin()}): ${e.message}. Instale com npm i -g @anthropic-ai/claude-code ou aponte CLAUDE_BIN.`))))
    p.on('close', () => (clearTimeout(limite), ok(o)))
  })
  const linhas = out.split('\n').filter(Boolean)
  const metricas = medir(linhas)
  const resposta = respostaFinal(linhas)
  let correcao
  try {
    correcao = corrigir(tarefa, formato, repo, original, resposta, copias)
  } catch (e) {
    correcao = { ok: false, erro: e.message }
  }
  const caracteres = Object.values(arquivos).reduce((s, x) => s + x.length, 0)
  const dado = { tarefa, formato, layout, n, modelo, copias, caracteres, arquivos: Object.keys(arquivos).length, duracaoMs: Date.now() - inicio, resposta: resposta.slice(0, 500), correcao, metricas }
  mkdirSync(join(saida, 'transcricoes'), { recursive: true })
  writeFileSync(join(saida, 'transcricoes', `${nome}.jsonl`), out)
  writeFileSync(arquivo, JSON.stringify(dado, null, 2))
  rmSync(base, { recursive: true, force: true })
  console.log(`${nome}: ${correcao.ok ? 'ok' : 'FALHOU'} · ${metricas.requisicoes} req · US$ ${metricas.custoUsd?.toFixed(3)}`)
  resumir(saida)
}

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** resumo.json e resumo.md da saída, por variante (formato e layout). */
export function resumir(saida) {
  const dados = readdirSync(saida)
    .filter((f) => f.endsWith('.json') && f.includes('__'))
    .map((f) => JSON.parse(readFileSync(join(saida, f), 'utf8')))
  const grupos = {}
  for (const d of dados) (grupos[`${d.formato}-${d.layout}`] ??= []).push(d)
  const linhas = Object.entries(grupos)
    .sort()
    .map(([k, ds]) => {
      const por = (tipo) => ds.filter((d) => tarefas(d.copias)[d.tarefa]?.tipo === tipo)
      return {
        variante: k,
        rodadas: ds.length,
        corretas: ds.filter((d) => d.correcao.ok).length,
        corretasEscrita: `${por('escrever').filter((d) => d.correcao.ok).length}/${por('escrever').length}`,
        invalidos: ds.filter((d) => d.correcao.valido === false).length,
        caracteres: Math.round(media(ds.map((d) => d.caracteres))),
        requisicoes: +media(ds.map((d) => d.metricas.requisicoes ?? 0)).toFixed(1),
        tokens: Math.round(media(ds.map((d) => d.metricas.tokens.total))),
        saida: Math.round(media(ds.map((d) => d.metricas.tokens.saida))),
        custoUsd: +media(ds.map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
        custoLer: +media(por('ler').map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
        custoEscrever: +media(por('escrever').map((d) => d.metricas.custoUsd ?? 0)).toFixed(4),
        errosFerramenta: +media(ds.map((d) => d.metricas.errosDeFerramenta)).toFixed(1)
      }
    })
  const total = dados.reduce((s, d) => s + (d.metricas.custoUsd ?? 0), 0)
  writeFileSync(join(saida, 'resumo.json'), JSON.stringify({ custoTotalUsd: total, linhas }, null, 2))
  const cab = ['variante', 'rodadas', 'corretas', 'corretasEscrita', 'invalidos', 'caracteres', 'requisicoes', 'tokens', 'saida', 'custoUsd', 'custoLer', 'custoEscrever', 'errosFerramenta']
  const md = [`# Bancada de formatos\n\nCusto total: US$ ${total.toFixed(2)} · ${dados.length} rodadas\n`, `| ${cab.join(' | ')} |`, `|${cab.map(() => ' --- ').join('|')}|`, ...linhas.map((l) => `| ${cab.map((c) => l[c]).join(' | ')} |`)]
  writeFileSync(join(saida, 'resumo.md'), md.join('\n') + '\n')
  return linhas
}

function opcoes(a) {
  const op = { formatos: FORMATOS, layouts: LAYOUTS, tarefas: null, rodadas: 2, paralelo: 4, copias: 6, modelo: 'claude-haiku-5-5', saida: null, soResumo: false, teto: Infinity }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--formatos') (op.formatos = v.split(',')), i++
    else if (a[i] === '--layouts') (op.layouts = v.split(',')), i++
    else if (a[i] === '--tarefas') (op.tarefas = v.split(',')), i++
    else if (a[i] === '--rodadas') (op.rodadas = Number(v)), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--copias') (op.copias = Number(v)), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--teto-usd') (op.teto = Number(v)), i++
    else if (a[i] === '--so-resumo') op.soResumo = true
    else throw new Error(`opção desconhecida: ${a[i]}`)
  }
  return op
}

async function main() {
  const op = opcoes(process.argv.slice(2))
  const original = corpus(op.copias)
  const saida = op.saida ?? join(AQUI, 'saida', `${new Date().toISOString().slice(0, 10)}-formato-${op.modelo.replace(/^claude-/, '')}`)
  mkdirSync(saida, { recursive: true })
  if (op.soResumo) return console.table(resumir(saida))
  const lista = op.tarefas ?? Object.keys(tarefas(op.copias))
  const fila = []
  // Intercalado (rodada, tarefa, variante): a hora e a carga da API não favorecem um formato.
  for (let n = 1; n <= op.rodadas; n++) for (const tarefa of lista) for (const formato of op.formatos) for (const layout of op.layouts) fila.push({ tarefa, formato, layout, n, modelo: op.modelo, saida, copias: op.copias, original, teto: op.teto })
  console.log(`${fila.length} rodadas com ${op.modelo}, saída em ${saida}`)
  const ativos = new Set()
  for (const item of fila) {
    while (ativos.size >= op.paralelo) await Promise.race(ativos)
    const p = rodada(item)
      .catch((e) => console.error(`${item.tarefa} ${item.formato}-${item.layout} ${item.n}: ${e.message}`))
      .finally(() => ativos.delete(p))
    ativos.add(p)
  }
  await Promise.all(ativos)
  console.table(resumir(saida))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
