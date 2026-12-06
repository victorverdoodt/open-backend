[English](README.md) · **Português**

# @vvpost/open-backend

Open Backend (`.obk`): o contrato técnico de um backend num texto de uma linha por objeto, que um diff mostra linha a
linha e que a IA lê com menos tokens. O pacote não depende do VVPost nem de nenhuma biblioteca: o VVPost é um cliente
dele ([vvpost-community](https://github.com/victorverdoodt/vvpost-community), em `packages/core/src/open-backend`).

| Módulo | O que faz |
| --- | --- |
| `notation.ts` | Notação do contrato (versão 0): `parseOpenBackend` e `emitOpenBackend` |
| `document.ts` | Documento genérico (versão 1): qualquer JSON em `.obk`, sem perda (`parseObDocument`, `emitObDocument`) |
| `types.ts` | Tipos em estilo TypeScript sobre JSON Schema (`parseType`, `emitType`) |
| `model.ts` | O modelo da notação v0 (`OpenBackend`, `ObConnector`, `ObEndpoint`, `ObObject`...) |
| `openapi.ts` | OpenAPI 3.x → Open Backend (`fromOpenApi`) |
| `i18n.ts` | Mensagens de erro em português; `setTranslator` troca o idioma |

Exporta TypeScript direto: `@vvpost/open-backend` para o índice e `@vvpost/open-backend/<módulo>` para cada arquivo.
Só importa ele mesmo, nem o Node (`test/boundary.test.ts` confere), e por isso roda em qualquer runtime JavaScript.

## A notação (versão 0)

Uma linha por objeto, filhos por indentação de dois espaços. A mesma entrada dá sempre o mesmo texto, e o texto volta
ao mesmo modelo.

```text
openbackend 0 loja
connector loja-api "Loja API" base={{LOJA_URL}}
  POST /pedidos criarPedido "Cria um pedido"
    body NovoPedido
    201 Pedido
schema Pedido {id: string, total: number>=0}
env homolog LOJA_URL LOJA_API_KEY*
kind outbox "Outbox" {table: string}
queue pedidos.criados "Pedido criado" payload=json{...} producer->service:loja @src/fila.js:3
```

- Primeira linha: `openbackend <versão> <nome>`, com opções `k=valor` depois do nome (`strict=true`).
- `connector <id> "<nome>"` e, dentro, um endpoint por linha: `MÉTODO /caminho id "<nome>"`. Filhos do endpoint:
  `params`, `query`, `headers` e `body` com um tipo, e um status (`200`, `4XX`, `default`) com o tipo da resposta.
- `schema <Nome> <tipo>`: schema citado por nome (`{"$ref": "schema:Nome"}`).
- `env <nome> VAR VAR*`: as variáveis do ambiente; `*` marca segredo. Nunca o valor.
- `kind <nome> "<título>" <tipo>`: declara um tipo de objeto novo com o schema dos atributos.
- Qualquer outro objeto: `<tipo> <nome> "<resumo>"` seguido de atributos `k=valor`, ligações `rel->tipo:nome` e fontes
  `@arquivo:linha`; `description "<texto>"` na linha de baixo, quando houver.
- Valor de atributo: texto sem espaço fica sem aspas; o resto vai em JSON.

## Os tipos

JSON Schema escrito no estilo TypeScript, sem perda:

```text
{id: string, total: number>=0, status: "aberto"|"pago", obs?: string|null "Observação", itens: Item[]}
```

`T[]` lista, `A|B` união (com `null`: anulável), `"x"` literal, `{a: T, b?: T}` objeto (`?`: não obrigatório),
`string<date-time>` formato, `string(1..80)` tamanho, `number>=0<=10` limites, `Nome` schema citado e `any` qualquer
coisa. O texto entre aspas depois do tipo é a descrição, e o que a forma curta não diz vai em `json{...}` no fim. Cada
significado tem uma escrita só.

## O documento genérico (versão 1)

Qualquer documento JSON (conector, fluxo, ambiente, configuração) em `.obk`, sem perda:

```text
openbackend 1 loja-api
flow loja-api.cancelarPedido "Cancela um pedido" extends=loja-api order=5
  node request "Request" type=request
    request method=POST url=/pedidos/{id}/cancelamento body={"motivo":"string"}
      bodySchema: {motivo: string}
```

`id` e `name` vão logo depois da cabeça; texto com quebra de linha vira bloco (`<campo> |`); lista de objetos de um campo
conhecido vira um filho por item, com a cabeça no singular (`nodes` → `node`); JSON Schema de `bodySchema` e `schema`
vira `<campo>: <tipo>`; objeto grande vira filho, e o resto vai na linha como `campo=valor`.
`parseObDocument(emitObDocument(d))` devolve `d` (a ordem dos campos pode mudar).

## Estado e instalação

Versão 0.x: a notação ainda pode mudar antes da 1.0, enquanto a bancada de agentes a mede. A versão sai sozinha: um
merge na `main` que muda a versão do `package.json` cria a tag `vX.Y.Z` e a GitHub Release. O pacote ainda não está no
npm; instale do git, preso a uma tag:

```sh
npm install github:victorverdoodt/open-backend#v0.1.0
```

Ele entrega TypeScript (sem etapa de build): use num bundler (Vite, esbuild) ou num runtime que lê `.ts`. No Vitest,
acrescente `server.deps.inline: ['@vvpost/open-backend']`.

## Benchmarks

Medidos no [vvpost-community](https://github.com/victorverdoodt/vvpost-community) com o Claude Code como agente, antes de o pacote ter repositório próprio. Os resumos
estão copiados em [`bench/resultados/`](bench/resultados) e cada tabela aponta a fonte. O custo é o que o Claude Code
informou em cada rodada (`total_cost_usd`); "requisições" são chamadas ao modelo.

### Tamanho, sem modelo

O mesmo contrato (as três APIs de exemplo de [`test/fixtures/openapi`](test/fixtures/openapi), repetidas 6 vezes: 18
conectores mais tabelas, filas, jobs e integrações), escrito em cada formato. Todos voltam ao mesmo modelo. Para
reproduzir: `npm run bench:tamanho` (sem chave, alguns segundos; os números abaixo saem iguais).

| Formato | Um arquivo | Um arquivo por conector | Em relação ao JSON |
| --- | ---: | ---: | ---: |
| JSON (formatado) | 120.657 caracteres | 122.811 | 100% |
| YAML | 77.678 | 79.037 | 64% |
| TOON | 67.572 | 68.974 | 56% |
| **Open Backend** | **25.370** | **25.801** | **21%** |

Em 11 backends públicos grandes (Spring Petclinic, microblog, Gitea, Saleor, Discourse, RealWorld NestJS, monolito
modular com DDD, Medusa, Petclinic em microsserviços, Online Boutique, eShop), o contrato do backend que os extratores
do VVPost acham no código (rotas, tabelas, filas, jobs, configuração, dependências...) ocupa de 39% a 59% do tamanho do
JSON em Open Backend, 50% no total (5,4 M → 2,7 M caracteres), sem perda nos 11.
[Tabela e commits usados](bench/resultados/2026-12-06-grandes-tamanho/cobertura.md) ·
fonte: [vvpost-community#197](https://github.com/victorverdoodt/vvpost-community/pull/197), `bench/agentes/grandes/cobertura.mjs`.

### Formatos com agente

O agente tem só as ferramentas de arquivo (sem MCP, sem script) e o contrato acima, e faz 6 tarefas: 2 de leitura
(achar um endpoint e os erros dele, ler os campos obrigatórios e um padrão) e 4 de escrita (campo novo, endpoint novo,
renomear um campo, fila nova). A escrita só conta se os arquivos voltarem ao modelo esperado sem mudar mais nada. 8
variantes (4 formatos × um arquivo ou um por conector) × 6 tarefas × 2 rodadas = 96 rodadas por modelo.

| Variante | Claude Haiku 5.5: corretas | requisições | tokens | US$/rodada | Claude Fable 5.2: corretas | requisições | tokens | US$/rodada |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JSON, um arquivo | 12/12 | 7,0 | 247 mil | 0,0091 | 12/12 | 4,0 | 93 mil | 0,208 |
| JSON, por conector | 12/12 | 5,7 | 144 mil | 0,0046 | 12/12 | 3,3 | 76 mil | 0,190 |
| YAML, um arquivo | 12/12 | 4,9 | 117 mil | 0,0039 | 12/12 | 3,9 | 89 mil | 0,191 |
| YAML, por conector | 12/12 | 4,8 | 115 mil | 0,0038 | 12/12 | 3,2 | 72 mil | 0,176 |
| TOON, um arquivo | 11/12 | 4,8 | 126 mil | 0,0054 | 12/12 | 3,7 | 83 mil | 0,196 |
| TOON, por conector | 12/12 | 4,6 | 112 mil | 0,0038 | 12/12 | 3,0 | 69 mil | 0,184 |
| **Open Backend, um arquivo** | 12/12 | **3,8** | **104 mil** | 0,0047 | 12/12 | 3,3 | 80 mil | 0,209 |
| **Open Backend, por conector** | 12/12 | 4,3 | **104 mil** | **0,0035** | 12/12 | 3,2 | 72 mil | **0,165** |

- Haiku (96 rodadas, US$ 0,46 no total): o Open Backend num arquivo usou 42% dos tokens e 54% das requisições do JSON
  num arquivo. A falha do TOON foi um arquivo inválido: o agente acrescentou um item à lista sem atualizar a contagem
  (`[30]`).
- Fable (96 rodadas, US$ 18,23): 96/96 corretas. O Open Backend com um arquivo por conector foi a variante mais barata,
  21% abaixo do JSON num arquivo e 13% abaixo do JSON por conector. Num arquivo só, custou o mesmo que o JSON.

Fontes: [Haiku](bench/resultados/2026-12-05-formato-haiku/resumo.md) ([vvpost-community#192](https://github.com/victorverdoodt/vvpost-community/pull/192)) ·
[Fable](bench/resultados/2026-12-06-formato-fable/resumo.md) (rodadas e transcrições em
[`f0bd533`](https://github.com/victorverdoodt/vvpost-community/tree/f0bd5337e91b18b16aa0211930603e8ef214f646/bench/agentes/resultados)).

### Agentes em 11 backends grandes

O contrato do backend dos 11 repositórios acima, como o `vvpost.backend.json` do VVPost (JSON) e como `contrato.obk`.
6 tarefas por repositório: localizar, ler, resumo (uma escrita), ligação nova, renomear e objeto novo.

| Modelo | Formato | Corretas | Requisições | Tokens | US$/rodada | Segundos |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Claude Haiku 5.5 (264 rodadas, US$ 1,22) | JSON | 130/132 | 6,8 | 185 mil | 0,0057 | 18 |
| | Open Backend | 129/132 | 3,9 | 97 mil | 0,0036 | 11 |
| Claude Fable 5.2 (132 rodadas, US$ 23,10) | JSON | 66/66 | 4,1 | 91 mil | 0,197 | 21 |
| | Open Backend | 66/66 | 3,5 | 75 mil | 0,153 | 15 |

Com o Open Backend, o Fable usou 18% menos tokens, custou 22% menos e terminou 29% mais rápido; o Haiku custou 37%
menos, com 48% menos tokens e 43% menos requisições. Fontes:
[Haiku](bench/resultados/2026-12-06-grandes-agentes-haiku-5-5/resumo.md),
[Fable](bench/resultados/2026-12-06-grandes-agentes-fable-5-2/resumo.md) ([vvpost-community#199](https://github.com/victorverdoodt/vvpost-community/pull/199),
`bench/agentes/grandes/agentes.mjs`, que precisa do CLI e dos extratores do VVPost).

São medidas únicas, com 1 ou 2 rodadas por célula e sem intervalo de confiança. Um benchmark mais amplo (mais
linguagens, tamanhos e modelos) está rodando e entra aqui quando terminar.

### Rodar os benchmarks

```sh
npm ci
npm run bench:tamanho                          # tamanho em cada formato, sem modelo e sem chave
npm run bench:tamanho -- --spec minha-api.yaml # também o seu OpenAPI (JSON ou YAML)
npm run bench:formatos -- --teto-usd 1         # bancada com agente, Claude Haiku 5.5, 96 rodadas (cerca de US$ 0,50)
npm run bench:formatos -- --modelo claude-fable-5-2 --teto-usd 25   # a rodada do Fable (cerca de US$ 18)
```

A bancada com agente roda o [Claude Code](https://docs.anthropic.com/en/docs/claude-code) (`npm i -g
@anthropic-ai/claude-code`), com login ou com `ANTHROPIC_API_KEY` no ambiente, e gasta dessa conta. Para conferir
rápido: `--tarefas localizar,campo --rodadas 1` (16 rodadas, alguns centavos no Haiku). O `--teto-usd` para de começar
rodadas quando a pasta de saída já gastou esse valor; a bancada é retomável (rode o mesmo comando depois de uma queda)
e grava em `bench/saida/` (`--saida` escolhe outra). Outras opções: `--formatos`, `--layouts`, `--paralelo`, `--copias`
(tamanho do contrato). O `resumo.md` da saída tem as mesmas colunas das tabelas acima.

## Uso

```ts
import { emitOpenBackend, fromOpenApi, parseOpenBackend } from '@vvpost/open-backend'

const ob = fromOpenApi(spec, 'loja-api')
const texto = emitOpenBackend(ob)
parseOpenBackend(texto) // o mesmo modelo
```

Os erros de leitura são `ObSyntaxError` (com `line`) e `TypeSyntaxError`. Para mensagens em outro idioma, registre um
tradutor: a chave é o texto em português, com `{variáveis}`.

```ts
import { setTranslator } from '@vvpost/open-backend'
setTranslator((chave, vars) => traduzir(chave, vars))
```

## Desenvolvimento

```sh
npm ci
npm run verify   # typecheck + testes
```

## Licença

Apache-2.0.
