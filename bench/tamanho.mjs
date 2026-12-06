// Tamanho do contrato em cada formato, sem modelo e sem chave: o mesmo modelo da bancada de formatos (os três backends
// de exemplo repetidos, bench/modelo.mjs) em JSON, YAML, TOON e Open Backend, num arquivo e num por conector, com a ida e
// volta conferida. Com --spec, mede também OpenAPI seus (JSON ou YAML), convertidos pelo fromOpenApi.
//
//   npm run bench:tamanho -- [--copias 6] [--spec api.yaml --spec outra.json] [--json]
//
// Tokens: aproximados, 4 caracteres por token (a contagem real depende do modelo; a bancada com agente mede a real).
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as yamlParse, stringify as yamlStringify } from 'yaml'
import { encode as toonEncode } from '@toon-format/toon'
import { createJiti } from 'jiti'
import { corpus, escrever, FORMATOS, igual, LAYOUTS, ler, ordenar } from './modelo.mjs'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { tmpdir } from 'node:os'

const RAIZ = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const jiti = createJiti(import.meta.url)
const { emitOpenBackend } = await jiti.import(join(RAIZ, 'src', 'notation.ts'))
const { fromOpenApi } = await jiti.import(join(RAIZ, 'src', 'openapi.ts'))

const NOMES = { json: 'JSON (formatado)', yaml: 'YAML', toon: 'TOON', ob: 'Open Backend' }

/** Caracteres de cada formato e layout do modelo da bancada, com a ida e volta conferida. */
export function medirModelo(copias = 6) {
  const original = corpus(copias)
  const base = mkdtempSync(join(tmpdir(), 'open-backend-tamanho-'))
  const linhas = []
  try {
    for (const formato of FORMATOS)
      for (const layout of LAYOUTS) {
        const arquivos = escrever(original, formato, layout)
        const pasta = join(base, `${formato}-${layout}`)
        for (const [p, t] of Object.entries(arquivos)) {
          mkdirSync(dirname(join(pasta, p)), { recursive: true })
          writeFileSync(join(pasta, p), t)
        }
        const caracteres = Object.values(arquivos).reduce((s, x) => s + x.length, 0)
        linhas.push({ variante: `${formato}-${layout}`, arquivos: Object.keys(arquivos).length, caracteres, tokensAprox: Math.round(caracteres / 4), idaEVolta: igual(ordenar(ler(pasta, formato)), ordenar(original)) })
      }
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
  const json = linhas.find((l) => l.variante === 'json-um').caracteres
  for (const l of linhas) l.relJson = `${Math.round((l.caracteres / json) * 100)}%`
  return { copias, conectores: original.connectors.length, linhas }
}

/** Um OpenAPI seu: a spec em JSON compacto e o modelo dela em cada formato. */
export function medirSpec(arquivo) {
  const texto = readFileSync(arquivo, 'utf8')
  const spec = arquivo.endsWith('.json') ? JSON.parse(texto) : yamlParse(texto)
  const ob = fromOpenApi(spec, 'api')
  const tam = {
    'OpenAPI original (JSON compacto)': JSON.stringify(spec).length,
    [NOMES.json]: JSON.stringify(ob, null, 2).length,
    [NOMES.yaml]: yamlStringify(ob, { lineWidth: 0 }).length,
    [NOMES.toon]: toonEncode(ob).length,
    [NOMES.ob]: emitOpenBackend(ob).length
  }
  return { arquivo, endpoints: ob.connectors[0]?.endpoints.length ?? 0, caracteres: tam }
}

function main() {
  const a = process.argv.slice(2)
  let copias = 6
  const specs = []
  let comoJson = false
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--copias') copias = Number(a[++i])
    else if (a[i] === '--spec') specs.push(resolve(a[++i]))
    else if (a[i] === '--json') comoJson = true
    else throw new Error(`opção desconhecida: ${a[i]}`)
  }
  const modelo = medirModelo(copias)
  const specsMedidas = specs.map(medirSpec)
  if (comoJson) return console.log(JSON.stringify({ modelo, specs: specsMedidas }, null, 2))
  console.log(`Modelo da bancada: ${modelo.conectores} conectores (${copias} cópias de loja, entregaja e transnorte)`)
  console.table(modelo.linhas)
  for (const s of specsMedidas) {
    console.log(`\n${s.arquivo} (${s.endpoints} endpoints)`)
    console.table(Object.entries(s.caracteres).map(([formato, caracteres]) => ({ formato, caracteres, tokensAprox: Math.round(caracteres / 4) })))
  }
  if (modelo.linhas.some((l) => !l.idaEVolta)) process.exit(1)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
