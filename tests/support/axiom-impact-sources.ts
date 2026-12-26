/*
 * Synthetic sources of Mercado Demo, in a Git repository of their own without a remote. They are a
 * separate reading material and never the version installed in the laboratory. Only Node modules
 * are imported, so a local script may run this file directly.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const lines = (...text: string[]) => text.join('\n') + '\n'

const before: Record<string, string> = {
  'README.md': lines(
    '# Mercado Demo: fontes sintéticas locais',
    '',
    'Material fictício para leitura. Não é o código instalado no laboratório da AXIOM.',
    '',
    '- `backend`: API de pagamentos e vendas.',
    '- `frontend`: aplicação web.',
    '- `contratos` e `docs`: contrato HTTP e manuais.',
  ),
  'backend/src/pagamento/estorno.ts': lines(
    "import type { Gateway, Pagamento, Resposta } from './gateway.js'",
    '',
    'export async function solicitarEstorno(gateway: Gateway, pagamento: Pagamento): Promise<Resposta> {',
    '  const pedido = { pagamento: pagamento.id, centavos: pagamento.centavos }',
    '  return gateway.enviar(pedido)',
    '}',
  ),
  'backend/src/pagamento/gateway.ts': lines(
    'export interface Pagamento { id: string; centavos: number }',
    'export interface Resposta { estorno: string }',
    'export interface Gateway {',
    '  enviar(pedido: { pagamento: string; centavos: number }): Promise<Resposta>',
    '}',
  ),
  'backend/src/financeiro/saldo.ts': lines(
    "import type { Banco } from '../banco.js'",
    '',
    'export function lancarCredito(banco: Banco, venda: string, centavos: number) {',
    "  return banco.executar('INSERT INTO lancamentos(venda, centavos) VALUES(?, ?);', [venda, -centavos])",
    '}',
  ),
  'backend/src/financeiro/conciliacao.ts': lines(
    "import type { Banco } from '../banco.js'",
    '',
    'export function lancamentosDoDia(banco: Banco, dia: string) {',
    "  return banco.listar('SELECT venda, centavos FROM lancamentos WHERE dia = ?;', [dia])",
    '}',
  ),
  'backend/src/banco.ts': lines(
    'export interface Banco {',
    '  executar(sql: string, valores: unknown[]): Promise<void>',
    '  listar(sql: string, valores: unknown[]): Promise<unknown[]>',
    '}',
  ),
  'backend/src/vendas/cancelamento.ts': lines(
    "import type { Banco } from '../banco.js'",
    "import { lancarCredito } from '../financeiro/saldo.js'",
    "import { solicitarEstorno } from '../pagamento/estorno.js'",
    "import type { Gateway, Pagamento } from '../pagamento/gateway.js'",
    "import { registrar } from './historico.js'",
    '',
    'export async function cancelarVenda(banco: Banco, gateway: Gateway, venda: string, pagamento: Pagamento) {',
    '  const { estorno } = await solicitarEstorno(gateway, pagamento)',
    '  await lancarCredito(banco, venda, pagamento.centavos)',
    "  await registrar(banco, venda, 'Cancelamento da venda registrado.')",
    "  await registrar(banco, venda, 'Solicitação de estorno ' + estorno + ' registrada.')",
    '}',
  ),
  'backend/src/vendas/historico.ts': lines(
    "import type { Banco } from '../banco.js'",
    '',
    '// FIN-031',
    'export function registrar(banco: Banco, venda: string, texto: string) {',
    "  return banco.executar('INSERT INTO historico(venda, texto) VALUES(?, ?);', [venda, texto])",
    '}',
  ),
  'backend/src/vendas/rotas.ts': lines(
    "import { cancelarVenda } from './cancelamento.js'",
    '',
    'export function registrarRotas(router: Router, { banco, gateway, buscarPagamento }: Servicos) {',
    "  router.post('/vendas/:id/cancelamento', async (pedido, resposta) => {",
    '    const { id } = pedido.params',
    '    await cancelarVenda(banco, gateway, id, await buscarPagamento(id))',
    '    resposta.status(202).end()',
    '  })',
    '}',
  ),
  'backend/tests/estorno.test.ts': lines(
    "import { solicitarEstorno } from '../src/pagamento/estorno.js'",
    '',
    "test('envia o valor integral do pagamento', async () => {",
    '  const pedidos: unknown[] = []',
    '  const gateway = { enviar: async (pedido: unknown) => { pedidos.push(pedido); return { estorno: "E-1" } } }',
    "  await solicitarEstorno(gateway, { id: 'P-1', centavos: 15000 })",
    "  assert.deepEqual(pedidos, [{ pagamento: 'P-1', centavos: 15000 }])",
    '})',
  ),
  'frontend/src/vendas/api.ts': lines(
    "import { http } from '../http.js'",
    '',
    'export function pedirCancelamento(id: string) {',
    '  return http.post(`/vendas/${id}/cancelamento`)',
    '}',
  ),
  'frontend/src/vendas/CancelarVenda.ts': lines(
    "import { pedirCancelamento } from './api.js'",
    '',
    'export async function aoCancelar(id: string, avisar: (texto: string) => void) {',
    '  await pedirCancelamento(id)',
    "  avisar('Venda cancelada.')",
    '}',
  ),
  'frontend/src/http.ts': lines(
    'export const http = {',
    "  post: (caminho: string) => fetch(caminho, { method: 'POST' }),",
    '}',
  ),
  'contratos/api-vendas.yaml': lines(
    'openapi: 3.1.0',
    'info:',
    '  title: API de vendas do Mercado Demo',
    '  version: 1.0.0',
    'paths:',
    '  /vendas/{id}/cancelamento:',
    '    post:',
    '      summary: Cancela a venda e solicita o estorno integral',
    '      responses:',
    "        '202':",
    '          description: Cancelamento aceito',
  ),
  'docs/manual-financeiro.md': lines(
    '# Manual financeiro',
    '',
    '- FIN-018. Estorno integral. Cada pagamento admite uma única solicitação de estorno integral.',
    '- FIN-024. Saldo. O saldo deve refletir o estorno efetivamente confirmado.',
    '- FIN-031. Histórico. O histórico deve registrar o cancelamento e a solicitação de estorno.',
    '- FIN-047. Prazo. A confirmação do crédito pode levar até 24 horas.',
    '',
    'O cancelamento é pedido por POST /vendas/{id}/cancelamento.',
  ),
}

/** The second and last commit: the two changes that the catalog describes for 4.18.2. */
const after: Record<string, string> = {
  'backend/src/pagamento/estorno.ts': lines(
    "import type { Gateway, Pagamento, Resposta } from './gateway.js'",
    '',
    'const prazoMs = 2000',
    'const tentativas = 2',
    '',
    'const esgotar = (ms: number) => new Promise<undefined>((pronto) => setTimeout(pronto, ms))',
    '',
    'export async function solicitarEstorno(gateway: Gateway, pagamento: Pagamento): Promise<Resposta> {',
    '  const pedido = { pagamento: pagamento.id, centavos: pagamento.centavos }',
    '  for (let tentativa = 1; tentativa <= tentativas; tentativa += 1) {',
    '    const resposta = await Promise.race([gateway.enviar(pedido), esgotar(prazoMs)])',
    '    if (resposta) return resposta',
    '  }',
    "  throw new Error('timeout do gateway')",
    '}',
  ),
  'frontend/src/vendas/CancelarVenda.ts': lines(
    "import { pedirCancelamento } from './api.js'",
    '',
    'export async function aoCancelar(id: string, avisar: (texto: string) => void) {',
    '  await pedirCancelamento(id)',
    "  avisar('Cancelamento solicitado. Acompanhe o estorno no histórico.')",
    '}',
  ),
}

function git(folder: string, ...command: string[]): string {
  const inherited = Object.entries(process.env).filter(([name]) => !/^git_/i.test(name))
  const date = '2026-12-20T12:00:00Z'
  return execFileSync('git', command, {
    cwd: folder,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...Object.fromEntries(inherited),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Mercado Demo',
      GIT_AUTHOR_EMAIL: 'demo@example.invalid',
      GIT_COMMITTER_NAME: 'Mercado Demo',
      GIT_COMMITTER_EMAIL: 'demo@example.invalid',
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  }).trim()
}

function write(folder: string, files: Record<string, string>): void {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), body)
  }
}

function commit(folder: string, files: Record<string, string>, message: string): string {
  write(folder, files)
  git(folder, 'add', '--all')
  git(folder, 'commit', '--quiet', '-m', message)
  return git(folder, 'rev-parse', 'HEAD')
}

const inRepository = (match: RegExp) =>
  Object.keys(before)
    .filter((name) => match.test(name))
    .map((name) => `fontes/${name}`)

/**
 * Create the repository, its two commits and the profile that authorizes them. The folder must be
 * new or empty, so nothing of anyone is ever replaced.
 */
export function prepareImpactSources(target: string) {
  const folder = resolve(target)
  mkdirSync(folder, { recursive: true })
  if (readdirSync(folder).length > 0) throw new Error('A pasta precisa estar vazia: ' + folder)
  const repository = join(folder, 'fontes')
  mkdirSync(repository)
  git(repository, 'init', '--quiet', '--initial-branch=main')
  git(repository, 'config', 'core.autocrlf', 'false')
  const base = commit(repository, before, 'Versão 4.18.1 das fontes sintéticas')
  const head = commit(repository, after, 'Versão 4.18.2: nova tentativa e mensagem')
  const profile = {
    schema: 1,
    product: 'mercado-demo',
    kind: 'synthetic-local',
    title: 'Mercado Demo: fontes sintéticas locais',
    authorization: 'Material fictício, preparado pelo operador para a demonstração local.',
    versions: [
      {
        version: '4.18.2',
        repositories: [{ name: 'Fontes do Mercado Demo', path: 'fontes', base, head }],
        documents: inRepository(/^(?:docs|contratos)\//),
        sources: inRepository(/^(?:backend|frontend)\//),
      },
    ],
  }
  const file = join(folder, 'perfil.json')
  writeFileSync(file, JSON.stringify(profile, undefined, 2) + '\n')
  return { folder, repository, file, profile }
}
