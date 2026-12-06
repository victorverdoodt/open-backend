import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src')

/** O pacote não importa nada de fora dele, nem o Node: roda em qualquer runtime JavaScript, sem dependências. */
describe('@vvpost/open-backend', () => {
  it('só importa o próprio pacote', () => {
    const out: string[] = []
    for (const name of readdirSync(ROOT).filter((n) => n.endsWith('.ts'))) {
      const text = readFileSync(join(ROOT, name), 'utf8')
      for (const m of text.matchAll(/(?:from\s+|(?:^|[\s;(=])import\s*\(?\s*|require\(\s*)['"]([^'"]+)['"]/gm)) {
        if (!/^\.\/[\w-]+$/.test(m[1]!)) out.push(`${name}: ${m[1]}`)
      }
    }
    expect(out).toEqual([])
  })

  it('não tem dependências de runtime', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as Record<string, unknown>
    expect(pkg['dependencies']).toBeUndefined()
    expect(pkg['peerDependencies']).toBeUndefined()
  })
})
