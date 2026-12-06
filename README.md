**English** · [Português](README.pt-BR.md)

# @vvpost/open-backend

Open Backend (`.obk`): a backend's technical contract as text with one line per object, which a diff shows line by line
and which AI reads with fewer tokens. The package depends neither on VVPost nor on any library: VVPost is one of its
clients ([vvpost-community](https://github.com/victorverdoodt/vvpost-community), in `packages/core/src/open-backend`).

| Module | What it does |
| --- | --- |
| `notation.ts` | Contract notation (version 0): `parseOpenBackend` and `emitOpenBackend` |
| `document.ts` | Generic document (version 1): any JSON as `.obk`, lossless (`parseObDocument`, `emitObDocument`) |
| `types.ts` | TypeScript-style types over JSON Schema (`parseType`, `emitType`) |
| `model.ts` | The v0 notation model (`OpenBackend`, `ObConnector`, `ObEndpoint`, `ObObject`...) |
| `openapi.ts` | OpenAPI 3.x → Open Backend (`fromOpenApi`) |
| `i18n.ts` | Error messages in Portuguese; `setTranslator` changes the language |

It exports TypeScript directly: `@vvpost/open-backend` for the index and `@vvpost/open-backend/<module>` for each file.
It only imports itself, not even Node (`test/boundary.test.ts` checks that), so it runs in any JavaScript runtime.

## The notation (version 0)

One line per object, children by two-space indentation. The same input always gives the same text, and the text reads
back to the same model.

```text
openbackend 0 shop
connector shop-api "Shop API" base={{SHOP_URL}}
  POST /orders createOrder "Creates an order"
    body NewOrder
    201 Order
schema Order {id: string, total: number>=0}
env staging SHOP_URL SHOP_API_KEY*
kind outbox "Outbox" {table: string}
queue orders.created "Order created" payload=json{...} producer->service:shop @src/queue.js:3
```

- First line: `openbackend <version> <name>`, with `k=value` options after the name (`strict=true`).
- `connector <id> "<name>"` and, inside it, one endpoint per line: `METHOD /path id "<name>"`. Endpoint children:
  `params`, `query`, `headers` and `body` with a type, and a status (`200`, `4XX`, `default`) with the response type.
- `schema <Name> <type>`: a schema cited by name (`{"$ref": "schema:Name"}`).
- `env <name> VAR VAR*`: the environment's variables; `*` marks a secret. Never the value.
- `kind <name> "<title>" <type>`: declares a new object kind with the schema of its attributes.
- Any other object: `<kind> <name> "<summary>"` followed by `k=value` attributes, `rel->kind:name` links and
  `@file:line` sources; `description "<text>"` on the line below, when there is one.
- Attribute values: text without spaces stays unquoted; the rest goes as JSON.

## Types

JSON Schema written in TypeScript style, lossless:

```text
{id: string, total: number>=0, status: "open"|"paid", note?: string|null "Note", items: Item[]}
```

`T[]` list, `A|B` union (with `null`: nullable), `"x"` literal, `{a: T, b?: T}` object (`?`: not required),
`string<date-time>` format, `string(1..80)` length, `number>=0<=10` bounds, `Name` cited schema and `any` anything. The
quoted text after the type is the description, and whatever the short form can't say goes in `json{...}` at the end.
Each meaning has a single spelling.

## The generic document (version 1)

Any JSON document (connector, flow, environment, configuration) as `.obk`, lossless:

```text
openbackend 1 shop-api
flow shop-api.cancelOrder "Cancels an order" extends=shop-api order=5
  node request "Request" type=request
    request method=POST url=/orders/{id}/cancellation body={"reason":"string"}
      bodySchema: {reason: string}
```

`id` and `name` go right after the head; text with line breaks becomes a block (`<field> |`); a list of objects in a
known field becomes one child per item, with the head in the singular (`nodes` → `node`); the JSON Schema in
`bodySchema` and `schema` becomes `<field>: <type>`; a large object becomes a child, and the rest goes on the line as
`field=value`. `parseObDocument(emitObDocument(d))` returns `d` (field order may change).

## Status and install

Version 0.x: the notation may still change before 1.0, while the agent benchmark measures it. Releases are automatic:
a merge to `main` that changes the version in `package.json` creates the `vX.Y.Z` tag and the GitHub Release. The package isn't on npm
yet; install it from git, pinned to a tag:

```sh
npm install github:victorverdoodt/open-backend#v0.1.0
```

It ships TypeScript (no build step): use it from a bundler (Vite, esbuild) or a runtime that reads `.ts`. In Vitest, add
`server.deps.inline: ['@vvpost/open-backend']`.

## Benchmarks

Measured in [vvpost-community](https://github.com/victorverdoodt/vvpost-community) with Claude Code as the agent, before this package had its own repository. The
summaries are copied to [`bench/resultados/`](bench/resultados) and each table links to its source. Costs are what
Claude Code reported for each run (`total_cost_usd`); "requests" are calls to the model.

### Size, no model

The same contract (the three sample APIs in [`test/fixtures/openapi`](test/fixtures/openapi), repeated 6 times: 18
connectors plus tables, queues, jobs and integrations), written in each format. Every format reads back to the same
model. Reproduce with `npm run bench:tamanho` (no key, a few seconds; the numbers below come out exactly).

| Format | One file | One file per connector | vs. JSON |
| --- | ---: | ---: | ---: |
| JSON (pretty) | 120,657 chars | 122,811 | 100% |
| YAML | 77,678 | 79,037 | 64% |
| TOON | 67,572 | 68,974 | 56% |
| **Open Backend** | **25,370** | **25,801** | **21%** |

On 11 large public backends (Spring Petclinic, microblog, Gitea, Saleor, Discourse, RealWorld NestJS, modular monolith
with DDD, Medusa, Petclinic microservices, Online Boutique, eShop), the backend contract that VVPost's extractors find
in the code (routes, tables, queues, jobs, configuration, dependencies...) takes 39% to 59% of the JSON size in Open
Backend, 50% overall (5.4 M → 2.7 M characters), lossless in all 11.
[Table and pinned commits](bench/resultados/2026-12-06-grandes-tamanho/cobertura.md) ·
source: [vvpost-community#197](https://github.com/victorverdoodt/vvpost-community/pull/197), `bench/agentes/grandes/cobertura.mjs`.

### Formats with an agent

The agent gets only file tools (no MCP, no scripts) and the contract above, and does 6 tasks: 2 reads (find an
endpoint and its errors, read required fields and a pattern) and 4 writes (add a field, add an endpoint, rename a field,
add a queue). A write only counts if the files read back to the expected model with nothing else changed. 8 variants
(4 formats × 1 file or one per connector) × 6 tasks × 2 runs = 96 runs per model.

| Variant | Claude Haiku 5.5: correct | requests | tokens | US$/run | Claude Fable 5.2: correct | requests | tokens | US$/run |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| JSON, one file | 12/12 | 7.0 | 247k | 0.0091 | 12/12 | 4.0 | 93k | 0.208 |
| JSON, per connector | 12/12 | 5.7 | 144k | 0.0046 | 12/12 | 3.3 | 76k | 0.190 |
| YAML, one file | 12/12 | 4.9 | 117k | 0.0039 | 12/12 | 3.9 | 89k | 0.191 |
| YAML, per connector | 12/12 | 4.8 | 115k | 0.0038 | 12/12 | 3.2 | 72k | 0.176 |
| TOON, one file | 11/12 | 4.8 | 126k | 0.0054 | 12/12 | 3.7 | 83k | 0.196 |
| TOON, per connector | 12/12 | 4.6 | 112k | 0.0038 | 12/12 | 3.0 | 69k | 0.184 |
| **Open Backend, one file** | 12/12 | **3.8** | **104k** | 0.0047 | 12/12 | 3.3 | 80k | 0.209 |
| **Open Backend, per connector** | 12/12 | 4.3 | **104k** | **0.0035** | 12/12 | 3.2 | 72k | **0.165** |

- Haiku (96 runs, US$ 0.46 in total): Open Backend in one file used 42% of the tokens and 54% of the requests of JSON in
  one file. The TOON miss was an invalid file: the agent added a list item without updating the count (`[30]`).
- Fable (96 runs, US$ 18.23): 96/96 correct. Open Backend with one file per connector was the cheapest variant, 21%
  below JSON in one file and 13% below JSON per connector. In one file it cost the same as JSON.

Sources: [Haiku](bench/resultados/2026-12-05-formato-haiku/resumo.md) ([vvpost-community#192](https://github.com/victorverdoodt/vvpost-community/pull/192)) ·
[Fable](bench/resultados/2026-12-06-formato-fable/resumo.md) (raw runs and transcripts at
[`f0bd533`](https://github.com/victorverdoodt/vvpost-community/tree/f0bd5337e91b18b16aa0211930603e8ef214f646/bench/agentes/resultados)).

### Agents on 11 large backends

The backend contracts of the 11 repositories above, as VVPost's `vvpost.backend.json` (JSON) and as `contrato.obk`.
6 tasks per repository: find, read, summarize (a write), add a link, rename, add an object.

| Model | Format | Correct | Requests | Tokens | US$/run | Seconds |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Claude Haiku 5.5 (264 runs, US$ 1.22) | JSON | 130/132 | 6.8 | 185k | 0.0057 | 18 |
| | Open Backend | 129/132 | 3.9 | 97k | 0.0036 | 11 |
| Claude Fable 5.2 (132 runs, US$ 23.10) | JSON | 66/66 | 4.1 | 91k | 0.197 | 21 |
| | Open Backend | 66/66 | 3.5 | 75k | 0.153 | 15 |

With Open Backend, Fable used 18% fewer tokens, cost 22% less and finished 29% faster; Haiku cost 37% less, with 48%
fewer tokens and 43% fewer requests. Sources: [Haiku](bench/resultados/2026-12-06-grandes-agentes-haiku-5-5/resumo.md),
[Fable](bench/resultados/2026-12-06-grandes-agentes-fable-5-2/resumo.md) ([vvpost-community#199](https://github.com/victorverdoodt/vvpost-community/pull/199),
`bench/agentes/grandes/agentes.mjs`, which needs VVPost's CLI and extractors).

These are single measurements with 1 or 2 runs per cell; no confidence intervals. A broader benchmark (more languages,
sizes and models) is running and will be added when it ends.

### Running the benchmarks

```sh
npm ci
npm run bench:tamanho                          # size in each format, no model, no key
npm run bench:tamanho -- --spec my-api.yaml    # also your own OpenAPI (JSON or YAML)
npm run bench:formatos -- --teto-usd 1         # agent benchmark, Claude Haiku 5.5, 96 runs (about US$ 0.50)
npm run bench:formatos -- --modelo claude-fable-5-2 --teto-usd 25   # the Fable run (about US$ 18)
```

The agent benchmark runs [Claude Code](https://docs.anthropic.com/en/docs/claude-code) (`npm i -g
@anthropic-ai/claude-code`), signed in or with `ANTHROPIC_API_KEY` in the environment, and spends from that account.
For a quick check: `--tarefas localizar,campo --rodadas 1` (16 runs, a few cents on Haiku). `--teto-usd` stops starting
runs once the output folder has spent that much; runs are resumable (rerun the same command after a failure) and go to
`bench/saida/` (`--saida` to choose). Other options: `--formatos`, `--layouts`, `--paralelo`, `--copias`
(contract size). The output's `resumo.md` has the same columns as the tables above.

## Usage

```ts
import { emitOpenBackend, fromOpenApi, parseOpenBackend } from '@vvpost/open-backend'

const ob = fromOpenApi(spec, 'shop-api')
const text = emitOpenBackend(ob)
parseOpenBackend(text) // the same model
```

Read errors are `ObSyntaxError` (with `line`) and `TypeSyntaxError`. For messages in another language, register a
translator: the key is the Portuguese text, with `{variables}`.

```ts
import { setTranslator } from '@vvpost/open-backend'
setTranslator((key, vars) => translate(key, vars))
```

## Development

```sh
npm ci
npm run verify   # typecheck + tests
```

## License

Apache-2.0.
