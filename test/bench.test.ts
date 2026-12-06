import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error módulo da bancada em JavaScript, sem tipos
import { corpus, corrigir, escrever, FORMATOS, LAYOUTS, ler, igual, ordenar } from '../bench/modelo.mjs'
// @ts-expect-error módulo da bancada em JavaScript, sem tipos
import { medirModelo } from '../bench/tamanho.mjs'

const pastas: string[] = []
afterEach(() => pastas.splice(0).forEach((p) => rmSync(p, { recursive: true, force: true })))

function gravar(arquivos: Record<string, string>): string {
  const pasta = mkdtempSync(join(tmpdir(), 'ob-bench-'))
  pastas.push(pasta)
  for (const [p, t] of Object.entries(arquivos)) {
    mkdirSync(dirname(join(pasta, p)), { recursive: true })
    writeFileSync(join(pasta, p), t)
  }
  return pasta
}

/** A bancada de formatos (bench/): o modelo, a ida e volta de cada formato e a correção, sem agente. */
describe('bancada de formatos', () => {
  it('os tamanhos são os das rodadas medidas (6 cópias, 18 conectores)', () => {
    const { conectores, linhas } = medirModelo(6)
    const c = Object.fromEntries(linhas.map((l: { variante: string; caracteres: number }) => [l.variante, l.caracteres]))
    expect(conectores).toBe(18)
    expect(c).toMatchObject({ 'json-um': 120657, 'yaml-um': 77678, 'toon-um': 67572, 'ob-um': 25370 })
    expect(linhas.every((l: { idaEVolta: boolean }) => l.idaEVolta)).toBe(true)
  })

  const variantes: [string, string][] = (FORMATOS as string[]).flatMap((f) => (LAYOUTS as string[]).map((l): [string, string] => [f, l]))
  it.each(variantes)('%s-%s volta ao mesmo modelo', (formato, layout) => {
    const original = corpus(2)
    const pasta = gravar(escrever(original, formato, layout))
    expect(igual(ordenar(ler(pasta, formato)), ordenar(original))).toBe(true)
  })

  it('a correção aceita a alteração certa e recusa a que estraga o resto', () => {
    const original = corpus(2)
    const pasta = gravar(escrever(original, 'json', 'um'))
    expect(corrigir('localizar', 'json', pasta, original, 'cancelarPedido: 404 e 409', 2).ok).toBe(true)
    const arquivo = join(pasta, 'contrato', 'contrato.json')
    const ob = JSON.parse(readFileSync(arquivo, 'utf8'))
    ob.schemas['loja02.Pedido'].properties.cupom = { type: 'string', maxLength: 20, description: 'Cupom de desconto aplicado' }
    writeFileSync(arquivo, JSON.stringify(ob))
    expect(corrigir('campo', 'json', pasta, original, '', 2).ok).toBe(true)
    ob.schemas['loja01.Pedido'].description = 'mexeu onde não devia'
    writeFileSync(arquivo, JSON.stringify(ob))
    expect(corrigir('campo', 'json', pasta, original, '', 2)).toMatchObject({ ok: false, certo: true, resto: false })
  })
})
