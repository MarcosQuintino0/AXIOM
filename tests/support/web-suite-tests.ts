import type { ProveOptions } from '../../src/modules/automation/web/prove/index.js'

// The coverage of this repository does not need the browsers and runners that each proof starts.
delete process.env.NODE_V8_COVERAGE

/** Shared steps live outside the tests: the check refuses a page locator repeated between them. */
export const helpers = `  async function salvar(page, caminho, botao, nome, quantidade) {
    await page.goto(caminho)
    await page.getByRole('textbox', { name: 'Nome' }).fill(nome)
    await page.getByRole('spinbutton', { name: 'Quantidade' }).fill(quantidade)
    await page.getByRole('button', { name: botao }).click()
  }
  const linha = (page, nome) => page.getByRole('row', { name: nome })
  const aviso = (page) => page.getByRole('status')`

const named = `    const nome = identidade().letras(12)
    limpeza.registrar('item ' + nome, () => request.delete('/api/items?name=' + nome))`
export const opening = `${named}
    await salvar(page, '/', 'Salvar', nome, '7')`
export const status = `    await expect(aviso(page)).toHaveText('Item ' + nome + ' salvo')`
export const row = `    await expect(linha(page, nome + ' 7 geral')).toBeVisible()`

/** A test from "title [ID]" and its lines: the last one validates, the one before acts. */
export function testOf(title: string, ...lines: string[]) {
  const [, name, id] = /^(.*) \[(.*)\]$/.exec(title) ?? []
  const parts = ['// Preparação', ...lines.slice(0, -2), '// Ação', ...lines.slice(-2, -1)]
  const body = [...parts, '// Validação', ...lines.slice(-1)].join('\n')
  return `  test('deve ${name}', { tag: '@${id}' }, async ({ page, request, limpeza }) => {\n${body}\n  })`
}

export const strong = testOf('mostrar ao salvar o item informado [IT-01]', opening, status, row)

export const classic = testOf(
  'mostrar pelo formulário clássico o item [IT-02]',
  named,
  `    await salvar(page, '/classic', 'Gravar', nome, '3')`,
  `    await expect(linha(page, nome + ' 3')).toBeVisible()`,
)

export const FULL: ProveOptions = {
  rounds: 3,
  workers: 4,
  limit: 8,
  phases: new Set(['check', 'rodadas', 'sabotagem']),
  only: undefined,
}
