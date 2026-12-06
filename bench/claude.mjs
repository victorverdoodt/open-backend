// O Claude Code como agente medido: o executável, o ambiente que ele recebe e as métricas da transcrição stream-json.
// Veio do vvpost-community (bench/agentes/rodar.mjs e requisicoes.mjs).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** O executável do Claude Code. No Windows o comando global é um claude.cmd, que o spawn sem shell não acha. CLAUDE_BIN escolhe outro. */
export function claudeBin() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN
  if (process.platform !== 'win32') return 'claude'
  const onde = spawnSync('where', ['claude'], { encoding: 'utf8' }).stdout ?? ''
  for (const achado of onde.split(/\r?\n/).filter(Boolean)) {
    if (/\.exe$/i.test(achado)) return achado
    const exe = join(dirname(achado), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
    if (existsSync(exe)) return exe
  }
  return 'claude'
}

/**
 * O agente medido recebe só estas variáveis (rede, certificados e o login do Claude Code: ANTHROPIC_API_KEY ou
 * CLAUDE_CODE_OAUTH_TOKEN): nada da sessão de quem roda, para ser um Claude Code comum.
 */
export const ENV_PASSA = /^(PATH|Path|USERPROFILE|APPDATA|LOCALAPPDATA|SystemRoot|SYSTEMROOT|ComSpec|PATHEXT|TEMP|TMP|HOMEDRIVE|HOMEPATH|windir|HOME|DISPLAY|XAUTHORITY|LANG|LC_ALL|TERM|TMPDIR|USER|SHELL|https?_proxy|HTTPS?_PROXY|no_proxy|NO_PROXY|GLOBAL_AGENT_.*|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|REQUESTS_CA_BUNDLE|ANTHROPIC_.*|CLAUDE_CODE_OAUTH_TOKEN|ProgramFiles|ProgramFiles\(x86\)|ProgramW6432|ProgramData|ALLUSERSPROFILE|SystemDrive|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/

/** Requisições ao modelo: mensagens do assistente com `message.id` distinto (uma requisição vem em vários eventos). */
function requisicoes(eventos) {
  const vistas = new Set()
  for (const e of eventos) {
    const id = e?.type === 'assistant' ? e.message?.id : null
    if (id) vistas.add(id)
  }
  return vistas.size
}

/** As métricas de uma rodada: tokens, requisições, custo, erros de ferramenta e se terminou. */
export function medir(linhas) {
  const ev = linhas
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter(Boolean)
  const init = ev.find((e) => e.type === 'system' && e.subtype === 'init')
  const fim = ev.findLast((e) => e.type === 'result')
  let erros = 0
  for (const e of ev)
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) if (e.type === 'user' && b.type === 'tool_result' && b.is_error) erros++
  const u = fim?.usage ?? {}
  return {
    claudeCode: init?.claude_code_version ?? null,
    modelo: init?.model ?? null,
    turnos: fim?.num_turns ?? null,
    errosDeFerramenta: erros,
    tokens: {
      entrada: u.input_tokens ?? 0,
      escritaCache: u.cache_creation_input_tokens ?? 0,
      leituraCache: u.cache_read_input_tokens ?? 0,
      saida: u.output_tokens ?? 0,
      total: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0)
    },
    requisicoes: requisicoes(ev),
    custoUsd: fim?.total_cost_usd ?? null,
    duracaoMs: fim?.duration_ms ?? null,
    terminou: fim?.subtype === 'success' && !fim?.is_error
  }
}

/** O texto final do agente (o `result` do Claude Code). */
export function respostaFinal(linhas) {
  for (let i = linhas.length - 1; i >= 0; i--) {
    try {
      const e = JSON.parse(linhas[i])
      if (e.type === 'result') return e.result ?? ''
    } catch {
      // linha cortada
    }
  }
  return ''
}
