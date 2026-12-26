import { Refusal } from '../../missions/model.js'
import { protect } from '../protect.js'

const hidden = '[dado oculto]'
const privateName =
  /password|passwd|pwd|senha|secret|token|authori[sz]ation|cookie|api[-_ ]?key|credential|\bcpf\b|\bcnpj\b|e-?mail|telefone|phone|session|nonce/i

/** Protect every text of a JSON value. A field with a private name is hidden whole. */
function safeValue(value: unknown): unknown {
  if (typeof value === 'string') return protect(value)
  if (Array.isArray(value)) return value.map(safeValue)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [
      protect(name),
      privateName.test(name) ? hidden : safeValue(entry),
    ]),
  )
}

/** Indented JSON that may leave the panel. */
export const safeJson = (value: unknown) => JSON.stringify(safeValue(value), null, 2) + '\n'

const local = /^(?:localhost|.*\.(?:local|localhost|internal)|\[.*\]|\d+(?:\.\d+){3})$/i

function linkProblem(link: string): string {
  if (!URL.canParse(link)) return 'não é um endereço válido'
  const url = new URL(link)
  if (url.protocol !== 'https:') return 'precisa usar https'
  if (url.username || url.password) return 'tem usuário ou senha'
  if (local.test(url.hostname)) return 'só abre neste computador ou na rede local'
  if ([...url.searchParams.keys()].some((name) => privateName.test(name)))
    return 'tem uma chave de acesso'
  return ''
}

/** Refuse a text whose links would not work, or would expose something, for who receives it. */
export function checkLinks(text: string): void {
  for (const [link] of text.matchAll(/\b[a-z][a-z\d+.-]*:\/\/[^\s<>"')\]]+/gi)) {
    const problem = linkProblem(link)
    // The link itself may hold a credential, so the message does not repeat it.
    if (problem) throw new Refusal(`Um endereço do texto ${problem}. Corrija e salve de novo.`)
  }
}
