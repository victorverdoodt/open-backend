import { afterEach, describe, expect, it } from 'vitest'
import * as ob from '../src/index'

/** A entrada única do pacote e as mensagens de erro (em português, ou pelo tradutor registrado). */
describe('@vvpost/open-backend', () => {
  afterEach(() => ob.setTranslator((key, vars) => key.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (m, k: string) => (vars?.[k] === undefined ? m : String(vars[k])))))

  it('a entrada do pacote lê e escreve a notação, o documento e os tipos', () => {
    const texto = 'openbackend 0 loja\n\nschema Pedido {id: string, total: number>=0}\n'
    expect(ob.emitOpenBackend(ob.parseOpenBackend(texto))).toBe(texto)
    const doc: ob.ObDocument = { name: 'x', roots: [{ kind: 'flow', value: { id: 'f', order: 2 } }] }
    expect(ob.parseObDocument(ob.emitObDocument(doc))).toEqual(doc)
    expect(ob.parseType(ob.emitType({ type: 'string', format: 'date-time' }))).toEqual({ type: 'string', format: 'date-time' })
    expect(ob.fromOpenApi({ openapi: '3.0.0', paths: {} }, 'api').connectors[0]?.id).toBe('api')
  })

  it('sem tradutor, a mensagem sai em português com as variáveis trocadas', () => {
    expect(() => ob.parseOpenBackend('openbackend 9 loja\n')).toThrow('versão 9 não suportada (esta lê a 0)')
  })

  it('com um tradutor registrado, a mensagem segue o idioma dele', () => {
    const en: Record<string, string> = { 'versão {v} não suportada (esta lê a {ob})': "version {v} isn't supported (this one reads {ob})" }
    ob.setTranslator((key, vars) => (en[key] ?? key).replace(/\{(\w+)\}/g, (m, k: string) => String(vars?.[k] ?? m)))
    expect(() => ob.parseOpenBackend('openbackend 9 loja\n')).toThrow("version 9 isn't supported (this one reads 0)")
  })
})
