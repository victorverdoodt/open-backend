// O modelo da bancada de formatos: os três backends de exemplo (test/fixtures/openapi) repetidos N vezes, com objetos de
// backend além dos endpoints, escrito em JSON, YAML, TOON e Open Backend, num arquivo (`um`) ou num por conector
// (`varios`); as tarefas de localizar, ler e alterar; e a correção, que lê os arquivos de volta para o modelo canônico.
// Veio do vvpost-community (bench/agentes/formato.mjs), onde foram medidos os números do README.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as yamlParse, stringify as yamlStringify } from 'yaml'
import { encode as toonEncode, decode as toonDecode } from '@toon-format/toon'
import { createJiti } from 'jiti'

const RAIZ = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const FIXTURES = join(RAIZ, 'test', 'fixtures', 'openapi')
const jiti = createJiti(import.meta.url)
const { emitOpenBackend, parseOpenBackend } = await jiti.import(join(RAIZ, 'src', 'notation.ts'))
const { fromOpenApi } = await jiti.import(join(RAIZ, 'src', 'openapi.ts'))

export const FORMATOS = ['json', 'yaml', 'toon', 'ob']
export const LAYOUTS = ['um', 'varios']
// A extensão `.ob` é a das rodadas medidas (o `.obk` veio depois): fica igual para os números se repetirem.
export const EXT = { json: 'json', yaml: 'yaml', toon: 'toon', ob: 'ob' }

// ---------------------------------------------------------------------------------------------------------------------
// O modelo: os três backends do bench, repetidos, com objetos de backend além dos endpoints.

export const clone = (v) => JSON.parse(JSON.stringify(v))
const renomearRefs = (v, mapa) =>
  Array.isArray(v)
    ? v.map((x) => renomearRefs(x, mapa))
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === '$ref' && typeof x === 'string' && mapa[x] ? mapa[x] : renomearRefs(x, mapa)]))
      : v

export function corpus(copias = 6) {
  const specs = Object.fromEntries(['loja', 'entregaja', 'transnorte'].map((n) => [n, yamlParse(readFileSync(join(FIXTURES, `${n}.yaml`), 'utf8'))]))
  const ob = { name: 'backends', connectors: [], schemas: {}, environments: [{ id: 'homolog', variables: [] }], kinds: [], objects: [] }
  ob.kinds.push({ name: 'requirement', title: 'Requisito', attributes: { type: 'object', properties: { status: { type: 'string', enum: ['proposto', 'aceito', 'feito'] }, doc: { type: 'string' } } } })
  for (let k = 1; k <= copias; k++) {
    const kk = String(k).padStart(2, '0')
    for (const [base, spec] of Object.entries(specs)) {
      const id = `${base}${kk}`
      const parte = fromOpenApi(clone(spec), id)
      const mapa = Object.fromEntries(Object.keys(parte.schemas).map((s) => [`schema:${s}`, `schema:${id}.${s}`]))
      const c = renomearRefs(parte.connectors[0], mapa)
      c.attrs.base = `{{${base.toUpperCase()}${kk}_URL}}`
      ob.connectors.push(c)
      for (const [s, schema] of Object.entries(parte.schemas)) ob.schemas[`${id}.${s}`] = renomearRefs(schema, mapa)
      ob.environments[0].variables.push({ name: `${base.toUpperCase()}${kk}_URL`, secret: false }, { name: `${base.toUpperCase()}${kk}_API_KEY`, secret: true })
      // Cada cópia difere um pouco, para que a resposta de uma não sirva para a outra.
      const pedido = ob.schemas[`${id}.Pedido`]
      if (pedido?.properties) pedido.properties[`canal${kk}`] = { type: 'string', description: `Canal de venda da cópia ${kk}` }
      if (base === 'loja') {
        ob.objects.push(
          { kind: 'table', name: `${id}.pedidos`, summary: 'Pedidos', attrs: { colunas: ['id', 'status', 'cep', 'total_centavos', 'criado_em'] }, links: [], source: [{ file: `src/${id}/db/schema.sql`, line: 10 + k }] },
          { kind: 'queue', name: `${id}.pedidos.criados`, summary: 'Pedido criado', attrs: { payload: { $ref: `schema:${id}.Pedido` }, broker: 'rabbitmq' }, links: [{ rel: 'produtor', to: `endpoint:${id}.criarPedido` }], source: [{ file: `src/${id}/fila.js`, line: 3 }] },
          { kind: 'job', name: `${id}.expirar-pedidos`, summary: 'Expira pedidos não pagos', attrs: { cron: `*/${5 + k} * * * *` }, links: [{ rel: 'altera', to: `table:${id}.pedidos` }], source: [{ file: `src/${id}/jobs/expirar.js` }] },
          { kind: 'integration', name: `${id}.frete`, summary: 'Cotação de frete', attrs: { timeoutMs: 2000 + k * 100 }, links: [{ rel: 'chama', to: `connector:transnorte${kk}` }, { rel: 'chama', to: `connector:entregaja${kk}` }], source: [] },
          { kind: 'requirement', name: `${id}.REQ-1`, summary: 'Pedido pago não expira', attrs: { status: 'aceito', doc: `docs/specs/${id}-pedidos.md#expiracao` }, links: [{ rel: 'cobre', to: `job:${id}.expirar-pedidos` }], source: [] }
        )
      }
    }
  }
  return ob
}

// ---------------------------------------------------------------------------------------------------------------------
// Escrever e ler cada formato

const servicoDe = (nome) => nome.split('.')[0]
const texto = (formato, parte) =>
  formato === 'json' ? JSON.stringify(parte, null, 2) + '\n' : formato === 'yaml' ? yamlStringify(parte, { lineWidth: 0 }) : formato === 'toon' ? toonEncode(parte) + '\n' : emitOpenBackend(parte)

const parcial = (ob, base) => ({ name: ob.name, connectors: [], schemas: {}, environments: [], kinds: [], objects: [], ...base })

/** Os arquivos do contrato: `contrato/contrato.<ext>` ou `contrato/index.<ext>` mais um arquivo por serviço. */
export function escrever(ob, formato, layout) {
  const ext = EXT[formato]
  if (layout === 'um') return { [`contrato/contrato.${ext}`]: texto(formato, ob) }
  const arquivos = { [`contrato/index.${ext}`]: texto(formato, parcial(ob, { environments: ob.environments, kinds: ob.kinds })) }
  for (const c of ob.connectors) {
    const schemas = Object.fromEntries(Object.entries(ob.schemas).filter(([n]) => servicoDe(n) === c.id))
    const objects = ob.objects.filter((o) => servicoDe(o.name) === c.id)
    arquivos[`contrato/${c.id}.${ext}`] = texto(formato, parcial(ob, { connectors: [c], schemas, objects }))
  }
  return arquivos
}

function lerTexto(formato, t) {
  if (formato === 'json') return JSON.parse(t)
  if (formato === 'yaml') return yamlParse(t)
  if (formato === 'toon') return toonDecode(t)
  return parseOpenBackend(t)
}

/** Lê os arquivos do contrato de volta e junta num modelo. Lança se algum não for válido. */
export function ler(pasta, formato) {
  const ext = `.${EXT[formato]}`
  const todos = []
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) andar(join(d, e.name))
      else if (e.name.endsWith(ext)) todos.push(join(d, e.name))
    }
  }
  andar(join(pasta, 'contrato'))
  const ob = { name: null, connectors: [], schemas: {}, environments: [], kinds: [], objects: [] }
  for (const f of todos.sort()) {
    let p
    try {
      p = lerTexto(formato, readFileSync(f, 'utf8'))
    } catch (e) {
      throw new Error(`${relative(pasta, f)}: ${e.message}`)
    }
    ob.name ??= p.name
    ob.connectors.push(...(p.connectors ?? []))
    Object.assign(ob.schemas, p.schemas ?? {})
    ob.environments.push(...(p.environments ?? []))
    ob.kinds.push(...(p.kinds ?? []))
    ob.objects.push(...(p.objects ?? []))
  }
  return ob
}

/** Forma canônica para comparar: chaves em ordem, `required` em ordem, campos vazios fora. */
export function canon(v, chave) {
  if (Array.isArray(v)) {
    const a = v.map((x) => canon(x))
    return chave === 'required' ? [...a].sort() : a
  }
  if (v && typeof v === 'object') {
    const o = {}
    for (const k of Object.keys(v).sort()) {
      const x = v[k]
      if (x === undefined || x === null) continue
      if (['attrs', 'links', 'source'].includes(k) && (Array.isArray(x) ? !x.length : !Object.keys(x).length)) continue
      o[k] = canon(x, k)
    }
    return o
  }
  return v
}
export const igual = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
export const ordenar = (ob) => ({ ...ob, connectors: [...ob.connectors].sort((a, b) => a.id.localeCompare(b.id)), objects: [...ob.objects].sort((a, b) => `${a.kind}:${a.name}`.localeCompare(`${b.kind}:${b.name}`)) })

// ---------------------------------------------------------------------------------------------------------------------
// Tarefas. `alvo` é a última cópia da loja. Cada uma diz o que fazer, o que tem que estar no modelo e o que pode mudar.

const MODELO_TXT =
  'O modelo: `connectors` (id, name, attrs, endpoints com id, method, path, name, attrs, links, params, query, headers, body e responses com status e type), `schemas` (nome → JSON Schema; citação com {"$ref": "schema:<nome>"}), `environments`, `kinds` e `objects` (kind, name, summary, attrs, links com rel e to `tipo:nome`, source com file e line, description).'
const NOTACAO_OB = [
  'Notação do Open Backend: uma linha por objeto, filhos com dois espaços.',
  '`connector <id> "nome" k=v` e, abaixo, `  MÉTODO /caminho <id> "resumo"` e, abaixo do endpoint, `    params|query|headers|body <tipo>` e `    <status> <tipo>`.',
  '`schema <Nome> <tipo>`; `env <id> VAR SEGREDO*`; `kind <nome> "título" <tipo>`; objeto: `<kind> <nome> "resumo" k=v rel->tipo:nome @arquivo:linha`.',
  'Tipos: `{a: string, b?: integer>=0}` (b opcional), `Nome` cita um schema, `T[]`, `"x"|"y"`, `string<date-time>`, `string(..20)` (tamanho), `T|null`, `"descrição"` depois do tipo e `json{...}` com o resto do JSON Schema.',
  'Valor de atributo: palavra sem espaço ou JSON (`k="a b"`, `k=[1,2]`, `k={"$ref":"schema:X"}`).'
].join(' ')

export function descricaoFormato(formato, layout) {
  const onde = layout === 'um' ? `no arquivo contrato/contrato.${EXT[formato]}` : `em contrato/: index.${EXT[formato]} (ambientes e kinds) e um arquivo por conector (<id>.${EXT[formato]}, com o conector, os schemas e os objetos dele)`
  if (formato === 'ob') return `O contrato do backend está ${onde}, na notação do Open Backend. ${NOTACAO_OB}`
  const nome = { json: 'JSON', yaml: 'YAML', toon: 'TOON (Token-Oriented Object Notation: YAML sem aspas, listas uniformes como tabela `chave[N]{campos}:` com uma linha por item)' }[formato]
  return `O contrato do backend está ${onde}, em ${nome}. ${MODELO_TXT} Schemas e objetos de um conector têm o nome com o prefixo do id do conector (\`loja01.Pedido\`).`
}

const resp = (ob, conector, id) => ob.connectors.find((c) => c.id === conector)?.endpoints.find((e) => e.id === id)

export function tarefas(copias) {
  const kk = String(copias).padStart(2, '0')
  const loja = `loja${kk}`
  const sem = (ob, f) => {
    const x = clone(ob)
    f(x)
    return ordenar(x)
  }
  return {
    localizar: {
      tipo: 'ler',
      pedido: `No conector ${loja}, qual endpoint cancela um pedido e quais status de erro (4xx) ele devolve? Responda numa linha: o id do endpoint e os status.`,
      resposta: (r) => /cancelarPedido/.test(r) && /404/.test(r) && /409/.test(r) && !/\b(400|422|503)\b/.test(r)
    },
    ler: {
      tipo: 'ler',
      pedido: `No conector ${loja}, quais campos são obrigatórios no corpo do endpoint que cria pedidos? E qual o padrão (regex) do CEP? Responda em uma linha.`,
      resposta: (r) => /itens/.test(r) && /\bcep\b/.test(r) && /\\d\{5\}-\?\\d\{3\}|\\\\d\{5\}/.test(r)
    },
    campo: {
      tipo: 'escrever',
      pedido: `Adicione ao schema ${loja}.Pedido o campo opcional \`cupom\`: texto de até 20 caracteres, descrição "Cupom de desconto aplicado". Não mude mais nada.`,
      confere: (ob) => {
        const c = ob.schemas[`${loja}.Pedido`]?.properties?.cupom
        return !!c && c.type === 'string' && c.maxLength === 20 && !(ob.schemas[`${loja}.Pedido`].required ?? []).includes('cupom')
      },
      resto: (ob) => sem(ob, (x) => delete x.schemas[`${loja}.Pedido`]?.properties?.cupom)
    },
    endpoint: {
      tipo: 'escrever',
      pedido: `Adicione ao conector ${loja} o endpoint GET /pedidos/{id}/rastreio, id \`obterRastreio\`, resumo "Rastreio do pedido": devolve 200 com um objeto {codigo: texto obrigatório, eventos: lista de textos obrigatória} e 404 com o schema de erro do conector. O parâmetro id tem o mesmo padrão do obterPedido. Não mude mais nada.`,
      confere: (ob) => {
        const e = resp(ob, loja, 'obterRastreio')
        if (!e || e.method !== 'GET' || e.path !== '/pedidos/{id}/rastreio') return false
        const r200 = e.responses?.find((r) => String(r.status) === '200')?.type
        const r404 = e.responses?.find((r) => String(r.status) === '404')?.type
        const pid = e.params?.properties?.id
        return !!r200 && r200.properties?.eventos?.type === 'array' && r200.properties?.codigo?.type === 'string' && [...(r200.required ?? [])].sort().join() === 'codigo,eventos' && r404?.$ref === `schema:${loja}.Erro` && pid?.pattern === '^ped-\\d+$'
      },
      resto: (ob) => sem(ob, (x) => {
        const c = x.connectors.find((c) => c.id === loja)
        if (c) c.endpoints = c.endpoints.filter((e) => e.id !== 'obterRastreio')
      })
    },
    renomear: {
      tipo: 'escrever',
      pedido: `No schema ${loja}.NovoPedido, renomeie o campo \`cep\` para \`cepEntrega\` (continua obrigatório, com a mesma descrição e o mesmo padrão). Só nesse schema; não mude mais nada.`,
      confere: (ob) => {
        const s = ob.schemas[`${loja}.NovoPedido`]
        return !!s?.properties?.cepEntrega && !s.properties.cep && (s.required ?? []).includes('cepEntrega') && !(s.required ?? []).includes('cep') && s.properties.cepEntrega.pattern === '^\\d{5}-?\\d{3}$'
      },
      resto: (ob) => sem(ob, (x) => {
        const s = x.schemas[`${loja}.NovoPedido`]
        if (!s?.properties?.cepEntrega) return
        const props = {}
        for (const [k, v] of Object.entries(s.properties)) props[k === 'cepEntrega' ? 'cep' : k] = v
        s.properties = props
        s.required = (s.required ?? []).map((r) => (r === 'cepEntrega' ? 'cep' : r))
      })
    },
    objeto: {
      tipo: 'escrever',
      pedido: `Registre no contrato a fila (kind \`queue\`) \`${loja}.pedidos.cancelados\`, resumo "Pedido cancelado", broker rabbitmq, payload o schema ${loja}.Pedido, produzida pelo endpoint cancelarPedido do ${loja} e definida em src/${loja}/fila.js linha 9. Siga o jeito da fila de pedidos criados. Não mude mais nada.`,
      confere: (ob) => {
        const o = ob.objects.find((o) => o.kind === 'queue' && o.name === `${loja}.pedidos.cancelados`)
        return !!o && o.attrs?.broker === 'rabbitmq' && o.attrs?.payload?.$ref === `schema:${loja}.Pedido` && (o.links ?? []).some((l) => l.to === `endpoint:${loja}.cancelarPedido`) && (o.source ?? []).some((s) => s.file === `src/${loja}/fila.js` && Number(s.line) === 9)
      },
      resto: (ob) => sem(ob, (x) => (x.objects = x.objects.filter((o) => o.name !== `${loja}.pedidos.cancelados`)))
    }
  }
}

/** Corrige uma rodada: as de leitura pela resposta, as de escrita pelo modelo lido de volta. */
export function corrigir(tarefa, formato, pasta, original, resposta, copias) {
  const t = tarefas(copias)[tarefa]
  let ob
  try {
    ob = ler(pasta, formato)
  } catch (e) {
    return { ok: false, valido: false, erro: e.message }
  }
  const intacto = igual(ordenar(ob), ordenar(original))
  if (t.tipo === 'ler') return { ok: t.resposta(resposta) && intacto, valido: true, intacto, resposta: t.resposta(resposta) }
  const certo = t.confere(ob)
  const resto = igual(t.resto(ob), t.resto(original))
  return { ok: certo && resto, valido: true, certo, resto }
}

