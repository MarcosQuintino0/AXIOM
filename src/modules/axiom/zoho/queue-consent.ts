/**
 * Decides whether an authorized plan may also be investigated with AI. It needs the grant of the
 * ticket, the authorization of the panel and texts that do not repeat what came from Zoho.
 */
import { digest } from '../../../core/shared/hash.js'
import { protect } from '../proofs/protect.js'
import type { Workspace } from '../workspace.js'
import { plainName, type TicketDetails } from './board-model.js'
import type { AssistantGrant, CheckGrant } from './check-grants.js'
import type { CheckPlan } from './queue-plan.js'

export type Consent =
  | { state: 'absent'; reason: string }
  | { state: 'blocked'; reason: string }
  | {
      state: 'ready'
      assistant: AssistantGrant
      /** Different from the local confirmation, so that one form never stands for the other. */
      confirmation: string
    }

/** Smallest text that is compared with Zoho. A shorter one repeats by chance. */
const minimum = 20
/** Addresses, paths of files or of the lab, and e-mails. */
const locations: readonly RegExp[] = [
  /:\/\/|\\|\S@\S/,
  /\bwww\.|\blocalhost\b|::1\b|\b\d{1,3}(?:\.\d{1,3}){3}\b/i,
  /\b[a-z\d-]+\.(?:com|net|org|br|io|dev|app|local|internal|test)\b/i,
  /(?:^|[\s"'(=:,;<>[{|])\/{1,2}\w|%2f/i,
]
const isSensitive = (text: string) =>
  locations.some((pattern) => pattern.test(text)) || protect(text) !== text

/** Every text that leaves the computer before the first reading. */
const sentTexts = (request: string, { criteria, checks }: CheckGrant) => [
  request,
  ...criteria,
  ...checks.flatMap(({ name, expected }) => [name, expected]),
]

function repeatsZoho(texts: string[], details: TicketDetails) {
  const items = [details, ...details.children]
  // A code without letters is only a number, which any value may contain.
  const codes = items.map(({ code }) => plainName(code)).filter((code) => /[a-z]/.test(code))
  const sources = items
    .flatMap((item) => [item.title, item.description, ...item.comments.map(({ text }) => text)])
    .map(plainName)
    .filter((source) => source.length >= minimum)
  return texts.map(plainName).some((text) => {
    if (codes.some((code) => text.includes(code))) return true
    for (let end = minimum; end <= text.length; end++) {
      const fragment = text.slice(end - minimum, end)
      if (sources.some((source) => source.includes(fragment))) return true
    }
    return false
  })
}

/**
 * Whether any value read in the lab has to stay in this computer. The operator authorized the
 * checks before knowing the values, so they follow the same rules as the texts of the grant.
 */
export const mustStayLocal = (values: string[], ticket: TicketDetails) =>
  values.some(isSensitive) || repeatsZoho(values, ticket)

/** The current consent for this plan, or why there is none. It sends nothing. */
export function consentOf({ options }: Workspace, plan: CheckPlan): Consent {
  const { grant, ticket, confirmation } = plan
  const { assistant } = grant
  const refuse = (state: 'absent' | 'blocked', reason: string): Consent => ({ state, reason })
  if (!assistant) return refuse('absent', 'O operador não autorizou IA para este chamado.')
  if (!options.allowAssistant)
    return refuse('blocked', 'A IA está desligada neste painel. Inicie com AXIOM_AGENTS=1.')
  const texts = sentTexts(assistant.request, grant)
  if (texts.some(isSensitive))
    return refuse(
      'blocked',
      'Os textos de envio da autorização têm endereço, caminho, e-mail ou dado que parece sensível.',
    )
  if (repeatsZoho(texts, ticket))
    return refuse(
      'blocked',
      'A autorização repete um texto ou código do Zoho. Escreva o pedido, os critérios e os nomes com palavras próprias, sem dados do cliente.',
    )
  const own = digest(JSON.stringify(['assistant', confirmation]))
  return { state: 'ready', assistant, confirmation: own }
}
