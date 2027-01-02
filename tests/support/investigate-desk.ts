/** A registered product with a recipe, and an investigation that follows a script. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TestContext } from 'node:test'

import { productSpace } from '../../src/modules/axiom/center.js'
import type { investigate } from '../../src/modules/axiom/investigate/investigate.js'
import { recipeFolder } from '../../src/modules/axiom/investigate/recipe.js'
import type { Defect, Report } from '../../src/modules/axiom/investigate/report.js'
import { Registry } from '../../src/modules/axiom/products.js'
import type { Options, Workspace } from '../../src/modules/axiom/workspace.js'

export type Investigate = typeof investigate
type Received = Parameters<Investigate>

const picture = 'provas/001-total/total-mjs-entregue-1/marcada-3.png'
const later = 'provas/001-total/total-mjs-entregue-1/tela-4.png'
const before = 'provas/001-total/total-mjs-anterior-1/tela-3.png'
const video = 'provas/001-total/total-mjs-entregue-1/video-1-1.webm'

export const sampleDefect = (change: Partial<Defect> = {}): Defect => ({
  title: 'O total <b>ignora</b> a quantidade',
  effect: 'Quem compra dois itens paga só um.',
  rule: 'O total soma preço vezes quantidade.',
  source: 'docs/regras.md',
  serious: true,
  proofs: [{ test: 'total', check: 'o total considera a quantidade' }],
  asked: true,
  reduced: false,
  lost: ['desconto sumiu (era 5)'],
  origin: 'entrega',
  evidence: {
    test: 'total',
    title: 'Dois itens iguais',
    steps: Array.from({ length: 3 }, () => ({
      label: 'POST /itens',
      who: 'ana',
      status: 201,
      sent: { preco: 10, quantidade: 2 },
    })),
    before: 20,
    after: 10,
    wanted: 20,
    picture,
    video,
    files: [picture, later, before, video],
  },
  ...change,
})

/** An opinion with one of each thing that the page must tell apart. */
export const sampleReport = (change: Partial<Report> = {}): Report => ({
  product: 'alpha',
  request: 'procure bugs no carrinho',
  kind: 'chamado',
  verdict: 'reprovar',
  written: undefined,
  summary: 'O total da compra sai menor do que deveria.',
  understood: 'Conferir se o carrinho soma certo.',
  deliveries: [{ repository: 'loja/web', before: 'a'.repeat(40), after: 'b'.repeat(40) }],
  items: [
    { text: 'Somar um item', situation: 'provado', already: true, note: '' },
    { text: 'Frete grátis', situation: 'nao-testado', already: false, note: 'Sem endereço.' },
  ],
  affected: [
    { where: 'Carrinho', tested: true, note: '' },
    {
      where: 'Nota fiscal',
      tested: false,
      depth: { deep: true, why: 'Refaz o total.' },
      note: 'Lê o total <b>já gravado</b>.',
    },
  ],
  defects: [sampleDefect()],
  cautions: [],
  suspicions: [
    { title: 'Fuso <b>errado</b>', why: 'Lido no código.', blocked: 'O relógio é fixo.' },
  ],
  discarded: [
    { id: 'x', title: 'Teste do rodapé', why: 'Não prova nada sobre o total.', broke: false },
  ],
  explained: ['total#2', 'total#4'].map((key) => ({ key, why: 'O pedido manda esconder.' })),
  doubts: ['O problema do pedido não apareceu na versão anterior: só acontece em julho.'],
  tests: [
    {
      id: 'total',
      title: 'Dois itens iguais',
      before: '1 passou',
      after: '1 de 1 falhou',
      runs: 2,
      files: [picture, video],
      saved: true,
    },
  ],
  changes: 1,
  untested: ['Pagamento com cartão'],
  refused: ['fonts.example.test'],
  turnedOff: ['Envio de e-mail'],
  notes: ['Nenhum teste mostrou o problema do pedido na versão anterior.'],
  spent: {
    turns: 12,
    ms: 294_000,
    costUsd: 0.62,
    model: 'modelo-de-teste',
    denied: [],
    problem: '',
  },
  at: '2026-01-10T12:00:00.000Z',
  ...change,
})

/** Write what the real investigation would leave in its folder. */
export function deliver({ output }: Received[0], report: Report) {
  const files = { [picture]: 'PICTURE', [before]: 'BEFORE', [video]: 'VIDEO-BYTES' }
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(output, name)), { recursive: true })
    writeFileSync(join(output, name), content)
  }
  writeFileSync(join(output, 'provas', 'registro.json'), '{}')
  writeFileSync(join(output, 'parecer.json'), JSON.stringify(report))
  return report
}

/** Folder of AXIOM with the product Alpha, its code and, when asked, its recipe. */
export function deskHome(context: TestContext, recipe = true) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-desk-'))
  const opened: Pick<Workspace, 'close'>[] = []
  context.after(async () => {
    await Promise.all(opened.map((space) => space.close()))
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const registry = new Registry(join(folder, 'casa'))
  const { id } = registry.add({ name: 'Alpha', base: '' })
  for (const role of ['product', 'tests'] as const) {
    const code = join(folder, role)
    mkdirSync(code)
    registry.connect(id, { name: `loja/${role}`, host: 'github', role, folder: code })
  }
  const home = join(folder, 'casa')
  if (recipe) writeRecipe(home, id)
  const product = registry.find(id)!
  /** Open the product. The folder only goes away after every space was closed. */
  const space = (options: Partial<Options> = {}) => {
    const defaults = { folder: home, allowAssistant: true, delay: 0 }
    const opening = productSpace(product, { ...defaults, ...options })
    opened.push(opening)
    return opening
  }
  return { folder, home, product, space, opened }
}

/** The smallest recipe that AXIOM accepts. */
export function writeRecipe(home: string, product: string) {
  const folder = recipeFolder(home, product)
  mkdirSync(folder, { recursive: true })
  const service = { nome: 'web', repositorio: 'loja/product', subir: ['node'], pronto: '/' }
  writeFileSync(
    join(folder, 'receita.json'),
    JSON.stringify({ descricao: 'Loja de teste.', servicos: [service] }),
  )
  writeFileSync(join(folder, 'apoio.mjs'), '')
}
