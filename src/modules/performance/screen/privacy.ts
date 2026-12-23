import type { Page } from 'playwright'

const SENSITIVE_PARAMETER = /token|senha|password|secret|api[-_]?key|auth|jwt|session|credential/i

/** The Network list shows the address of the call, so it may not carry a credential. */
export function assertCleanAddress(address: string, secrets: readonly string[]): void {
  const url = new URL(address)
  const leaked = secrets.some(
    (secret) => address.includes(secret) || address.includes(encodeURIComponent(secret)),
  )
  if (leaked || [...url.searchParams.keys()].some((name) => SENSITIVE_PARAMETER.test(name)))
    throw new Error(
      'O endereço da chamada carrega senha ou token na consulta: o print do Network não é salvo',
    )
}

async function hasFilledPassword(page: Page): Promise<boolean> {
  for (const frame of page.frames()) {
    for (const field of await frame.locator('input[type=password]').all())
      if ((await field.isVisible()) && (await field.inputValue())) return true
  }
  return false
}

/** True when a secret is readable on the page outside the hidden elements. */
async function showsSecret(
  page: Page,
  hidden: readonly string[],
  secrets: readonly string[],
): Promise<boolean> {
  const found = await Promise.all(hidden.map((item) => page.locator(item).elementHandles()))
  return page.evaluate(
    ({ elements, values }) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const texts: string[] = []
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (!elements.some((e) => e.contains(node)) && node.parentElement?.checkVisibility())
          texts.push(node.textContent ?? '')
      for (const field of document.querySelectorAll('input, textarea'))
        if (!elements.some((e) => e.contains(field)) && field.checkVisibility())
          texts.push((field as HTMLInputElement).value)
      return values.some((value) => texts.join(' ').includes(value))
    },
    { elements: found.flat(), values: secrets.filter((value) => value.length >= 4) },
  )
}

/** Picture of the screen with the listed elements covered, refused when a secret would show. */
export async function safeScreenshot(
  page: Page,
  hidden: readonly string[],
  secrets: readonly string[],
): Promise<Buffer> {
  if (await hasFilledPassword(page))
    throw new Error('Há um campo de senha preenchido visível na tela: o print não é salvo')
  for (const item of hidden)
    if (!(await page.locator(item).count()))
      throw new Error(`"esconder" não encontrou nada com ${item}: confira o seletor`)
  if (await showsSecret(page, hidden, secrets))
    throw new Error(
      'Um valor vindo de ${...} aparece na tela: inclua o elemento em "esconder". O print não é salvo',
    )
  return page.screenshot({
    mask: hidden.map((item) => page.locator(item)),
    maskColor: '#3c4043',
    animations: 'disabled',
  })
}
