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

export const testOf = (title: string, ...lines: string[]) =>
  `  test('${title}', async ({ page, request, limpeza }) => {\n${lines.join('\n')}\n  })`

export const strong = testOf('Salvar mostra o item informado [IT-01]', opening, status, row)

export const classic = testOf(
  'Gravar pelo formulário clássico mostra o item [IT-02]',
  named,
  `    await salvar(page, '/classic', 'Gravar', nome, '3')
    await expect(linha(page, nome + ' 3')).toBeVisible()`,
)

export const FULL: ProveOptions = {
  rounds: 3,
  workers: 4,
  limit: 8,
  phases: new Set(['check', 'rodadas', 'sabotagem']),
  only: undefined,
}
