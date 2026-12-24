import type { ElementHandle, Frame, Page } from 'playwright'

import { SECRET_PARAMETERS } from '../../../core/shared/secret-parameters.js'
import { maskSecrets } from '../../../tools/performance/server.js'

const CREDENTIAL = /token|senha|password|secret|api[-_]?key|auth|jwt|session|credential/i
const CREDENTIAL_NAME = new RegExp(`^(?:${SECRET_PARAMETERS})$`, 'i')
const PERSONAL = new Set('cpf cnpj email mail telefone phone celular nome senha key sig'.split(' '))
/** An e-mail address, a CPF and a CNPJ as they are usually written. */
const PERSONAL_VALUE =
  /[^\s@/?&=]+@[^\s@/?&=]+\.[a-z]{2,}|\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/gi

/** Check digits tell a CPF or a CNPJ from any other long number. */
function isDocumentNumber(digits: string): boolean {
  const base = digits.length - 2
  const highest = digits.length === 11 ? 11 : 9
  const valid = [base, base + 1].every((size) => {
    let sum = 0
    for (let index = 0; index < size; index++)
      sum += Number(digits[index]) * (((size - 1 - index) % (highest - 1)) + 2)
    return ((sum * 10) % 11) % 10 === Number(digits[size])
  })
  return valid && new Set(digits).size > 1
}

const BARE_DOCUMENT = /(?<!\d)(?:\d{14}|\d{11})(?!\d)/g
const hasBareDocument = (text: string) => (text.match(BARE_DOCUMENT) ?? []).some(isDocumentNumber)

const wordsOf = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)

/** "clienteCpf", "user_email" and "e-mail" are recognised by their words. */
function sensitiveName(name: string): boolean {
  return (
    CREDENTIAL.test(name) ||
    CREDENTIAL_NAME.test(name) ||
    /^documento$/i.test(name) ||
    wordsOf(name).some((word) => PERSONAL.has(word))
  )
}

const forms = (secrets: readonly string[]) =>
  secrets.filter((value) => value.length >= 4).flatMap((v) => [v, encodeURIComponent(v)])

/** The Network list shows the address of the call, so it may not carry anything sensitive. */
export function assertCleanAddress(address: string, secrets: readonly string[]): void {
  const url = new URL(address)
  const decoded = [url.pathname, ...url.searchParams.values()].join(' ')
  const unsafe =
    forms(secrets).some((secret) => address.includes(secret)) ||
    [...url.searchParams.keys()].some(sensitiveName) ||
    decoded.replaceAll('%40', '@').match(PERSONAL_VALUE) ||
    hasBareDocument(decoded)
  if (unsafe)
    throw new Error(
      'O endereço de uma chamada listada carrega senha, token ou dado pessoal: o print do Network não é salvo. Meça a API sem esse parâmetro.',
    )
}

const PARAMETER = /([?&])([^=&#\s"]+)=([^&#\s"]+)/g
const CREDENTIAL_WORDS = new Set(
  'token secret signature apikey jsessionid senha password passwd pwd jwt credential credentials authorization bearer'.split(
    ' ',
  ),
)
/** Also glued to another word: "accesstoken", "x-api-key", "clientSecret", "PHPSESSID". */
const CREDENTIAL_END =
  /(?:token|secret|password|senha|(?:api|access|private)[-_]?key|sess(?:ion)?[-_]?id)$/i

/** By whole words: "authorId" and "sessionType" are ordinary filters and must stay comparable. */
const isCredential = (name: string) =>
  CREDENTIAL_NAME.test(name) ||
  /^(?:session|sid)$/i.test(name) ||
  CREDENTIAL_END.test(name) ||
  wordsOf(name).some((word) => CREDENTIAL_WORDS.has(word))

/** Text safe to write in tela.json or to show. */
export function maskText(text: string, secrets: readonly string[]): string {
  return maskSecrets(text, forms(secrets))
    .replace(PARAMETER, (whole, start: string, name: string) =>
      isCredential(name) ? `${start}${name}=***` : whole,
    )
    .replaceAll('%40', '@')
    .replace(PERSONAL_VALUE, '***')
    .replace(BARE_DOCUMENT, (digits) => (isDocumentNumber(digits) ? '***' : digits))
}

async function hasFilledPassword(page: Page): Promise<boolean> {
  for (const frame of page.frames()) {
    for (const field of await frame.locator('input[type=password]').all())
      if ((await field.isVisible()) && (await field.inputValue())) return true
  }
  return false
}

/** The frame, or the frame that holds it, sits inside a hidden element. */
async function frameIsHidden(frame: Frame, hidden: ElementHandle<Node>[]): Promise<boolean> {
  let top = frame
  while (top.parentFrame()?.parentFrame()) top = top.parentFrame()!
  const element = await top.frameElement()
  return element.evaluate((node, elements) => elements.some((item) => item.contains(node)), hidden)
}

/**
 * Visible texts and field values of a frame outside the hidden elements. Playwright's `*` also
 * reaches the elements of open shadow roots.
 */
function readableTexts(frame: Frame, hidden: ElementHandle<Node>[]): Promise<string[]> {
  return frame.locator('*').evaluateAll((nodes, elements) => {
    const shown = nodes.filter((node) => {
      let above: Node | null = node
      while (above && !elements.includes(above))
        above = above.parentNode ?? (above instanceof ShadowRoot ? above.host : null)
      return !above && node.checkVisibility()
    })
    return shown.map((node) =>
      node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
        ? node.value
        : [...node.childNodes, ...(node.shadowRoot?.childNodes ?? [])]
            .filter((child) => child instanceof Text)
            .map((child) => child.textContent)
            .join(''),
    )
  }, hidden)
}

/** True when a secret is readable on the page outside the hidden elements. */
async function showsSecret(
  page: Page,
  hidden: readonly string[],
  secrets: readonly string[],
): Promise<boolean> {
  const values = secrets.filter((value) => value.length >= 4)
  if (!values.length) return false
  const found = await Promise.all(hidden.map((item) => page.locator(item).elementHandles()))
  const covered: ElementHandle<Node>[] = found.flat()
  for (const frame of page.frames()) {
    const main = frame === page.mainFrame()
    if (!main && (await frameIsHidden(frame, covered))) continue
    const text = (await readableTexts(frame, main ? covered : [])).join(' ')
    if (values.some((value) => text.includes(value))) return true
  }
  return false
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
