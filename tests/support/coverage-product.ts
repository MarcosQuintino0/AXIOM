/** A small synthetic product on disk, with screens, documents, a contract and automation. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { productSpace } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import type { CoverageOptions } from '../../src/modules/axiom/coverage/engine.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { Registry } from '../../src/modules/axiom/products.js'
import { zohoLink } from '../../src/modules/axiom/zoho/link.js'

export const nav = `<!doctype html><html lang="pt-BR"><head><title>Loja Teste</title></head><body>
<nav><a href="/"><span aria-hidden="true">◫</span>Visão geral</a>
<a href="/pedidos">Pedidos</a><a href="/estoque">Estoque</a><a href="/ajuda.md">Manual</a></nav>
<label for="q">Quantidade</label><input id="q" type="number"></body></html>`

export const manual = `# Manual

## Pedidos

O desconto de um pedido pode ser de no máximo R$ 50,00. A equipe atende em horário comercial.

### Critérios de aceite

- Reabrir o pedido mantém o desconto gravado.

## Estoque

O saldo disponível corresponde ao físico menos o reservado.

## Assinaturas

O cancelamento só vale no fim do período.
`

const responses = { '200': { description: 'ok' }, '422': { description: 'recusado' } }
export const contract = {
  openapi: '3.0.3',
  info: { title: 'Loja', version: '1' },
  paths: {
    '/api/pedidos/{id}': {
      patch: {
        tags: ['Vendas'],
        summary: 'Alterar pedido',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['desconto'],
                properties: {
                  desconto: { type: 'integer', minimum: 0, maximum: 5000 },
                  motivo: { type: 'string', maxLength: 20, nullable: true },
                  itens: { type: 'array', items: { type: 'object' } },
                },
              },
            },
          },
        },
        responses,
      },
    },
    '/api/clientes': {
      get: { tags: ['Clientes'], summary: 'Listar clientes', responses: { '200': {}, '204': {} } },
    },
  },
}

export interface Sandbox {
  folder: string
  /** Write one file of the product (`web`) or of its automation (`qa`). */
  write: (repository: 'web' | 'qa', path: string, content: string) => void
  remove: (repository: 'web' | 'qa', path: string) => void
  dispose: () => void
}

/** Create the files of the synthetic product in a temporary folder. */
export function sandbox(): Sandbox {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-coverage-'))
  const place = (repository: string, path: string) => join(folder, repository, path)
  const write: Sandbox['write'] = (repository, path, content) => {
    mkdirSync(dirname(place(repository, path)), { recursive: true })
    writeFileSync(place(repository, path), content)
  }
  write('web', 'package.json', JSON.stringify({ name: 'loja', version: '2.4.0' }))
  write('web', 'index.html', nav)
  write('web', 'docs/manual.md', manual)
  write('web', 'docs/openapi.json', JSON.stringify(contract, undefined, 2))
  write('qa', 'package.json', '{}')
  return {
    folder,
    write,
    remove: (repository, path) => rmSync(place(repository, path)),
    dispose: () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }),
  }
}

const offline = () =>
  zohoLink({
    read: async () => undefined,
    save: async () => undefined,
    clear: async () => undefined,
  })

/** The GitHub client of the tests: every repository answers without a single run. */
const noRuns: Command = async () => ({
  ...{ code: 0, stderr: '' },
  stdout: Buffer.from(JSON.stringify({ workflow_runs: [], jobs: [], artifacts: [] })),
})

/** Register the product and open its workspace. Nothing reaches the network. */
export function openShop(
  box: Sandbox,
  {
    base = '',
    allowed = false,
    ...coverage
  }: CoverageOptions & { base?: string; allowed?: boolean } = {},
) {
  const home = join(box.folder, 'home')
  const registry = new Registry(home)
  const product = registry.find('loja-teste') ?? registry.add({ name: 'Loja Teste', base })
  registry.connect(product.id, {
    ...{ name: 'demo/loja', host: 'gitlab', role: 'product', folder: join(box.folder, 'web') },
  })
  const linked = registry.connect(product.id, {
    ...{ name: 'demo/loja-testes', host: 'github', role: 'tests', folder: join(box.folder, 'qa') },
  })
  const space = productSpace(linked, {
    ...{ folder: home, allowAssistant: allowed, delay: 0 },
    linkFor: offline,
    github: new GitHub(noRuns),
    coverage: { freshMs: 0, ...coverage },
  })
  return space
}
