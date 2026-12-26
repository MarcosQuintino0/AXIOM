/** Where the tests really looked and what stays out of the conclusion, from the records. */
import { esc, mark } from '../design/components.js'
import { block, line } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type { AttemptView, Rule } from '../missions/model.js'
import type { Proof } from '../proofs/model.js'
import { everyCase } from './case-shared.js'
import type { MissionProps } from './mission-shared.js'
import { vaultOf } from './proof-shared.js'

export interface Layer {
  name: string
  /** What was read there, or why nothing was. */
  text: string
  verified: boolean
}

const casesOf = (proofs: Proof[]) =>
  plural(new Set(proofs.map(({ caseId }) => caseId)).size, 'caso', 'casos')

/** Steps really clicked on the page of the product and the requests that it made. */
function recordedLayers(proofs: Proof[] | undefined): Layer[] {
  const all = proofs ?? []
  const clicked = all.filter(({ steps }) => steps.some(({ shown }) => shown))
  const called = all.filter(({ steps }) => steps.some(({ exchanges }) => exchanges.length))
  const clicks = clicked.flatMap(({ steps }) => steps.filter(({ shown }) => shown)).length
  const calls = called.flatMap(({ steps }) => steps.flatMap(({ exchanges }) => exchanges)).length
  const none = proofs ? 'Nenhum registro desta parte.' : 'A gravação de evidências está desligada.'
  return [
    {
      name: 'Tela do produto',
      text: clicks
        ? `${plural(clicks, 'passo feito', 'passos feitos')} na tela, em ${casesOf(clicked)}.`
        : none,
      verified: clicks > 0,
    },
    {
      name: 'Serviço usado pela tela',
      text: calls
        ? `${plural(calls, 'chamada gravada', 'chamadas gravadas')}, em ${casesOf(called)}.`
        : none,
      verified: calls > 0,
    },
  ]
}

/** Only a refund case calls for the distinction between the local service and a bank. */
export const involvesRefund = (attempt: AttemptView) =>
  everyCase(attempt).some(
    ({ spec, results }) =>
      spec.program?.steps.some((step) => step.action === 'cancel-sale') ||
      results.some(({ evidence }) => /estorno/i.test(evidence.expected)),
  )

/** Each layer with its own support. A layer without a record is never called verified. */
export function layersOf(attempt: AttemptView, proofs: Proof[] | undefined): Layer[] {
  const read = everyCase(attempt).filter(({ results }) =>
    results.some(({ evidence }) => evidence.inconclusive === undefined),
  ).length
  return [
    ...recordedLayers(proofs),
    {
      name: 'Banco do laboratório',
      text: read
        ? `Registros lidos depois do teste, em ${plural(read, 'caso', 'casos')}.`
        : 'Nenhum registro foi lido.',
      verified: read > 0,
    },
    ...(involvesRefund(attempt)
      ? [
          {
            name: 'Banco e cartão do cliente',
            text: 'Os testes usam só o laboratório local.',
            verified: false,
          },
        ]
      : []),
  ]
}

/** The layers that the tests reached. */
export function whereBlock(props: MissionProps, attempt: AttemptView) {
  return block(
    { id: 'where', icon: 'file-search', title: 'Onde investigamos' },
    '<p>“Verificado” diz que o teste passou por ali. Não diz que o resultado foi certo.</p>',
    ...layersOf(attempt, vaultOf(props)?.of(attempt.id)).map(({ name, text, verified }) =>
      line({
        title: name,
        lines: [{ text }],
        markHtml: verified
          ? mark('pass', 'check', 'Verificado')
          : mark('idle', 'minus', 'Não verificado'),
      }),
    ),
  )
}

/** Limits of the engine, with the title of each case in the place of its number. */
export function limitTexts(attempt: AttemptView, rules: Pick<Rule, 'id' | 'title'>[] = []) {
  const titles = new Map(everyCase(attempt).map(({ spec }) => [spec.id, spec.title]))
  const named = (id: string) => {
    const title = titles.get(id)
    return title === undefined ? id : `“${title}”`
  }
  const ruled = (id: string) => {
    const title = rules.find((rule) => rule.id === id)?.title
    return title === undefined ? id : `A regra “${title}”`
  }
  // A failure is a result, and the page already shows it.
  return attempt.limits
    .filter((text) => !/^RV-\d+, caso do revisor, falhou: /.test(text))
    .map((text) =>
      text
        .replace(/^RV-\d+, caso do revisor, /, 'Um caso do revisor ')
        .replace(/^(?:CT|RV)-\d+/, named)
        .replace(/^FIN-\d+(?= tem fontes)/, ruled)
        .replace(/(?<=^A evidência de )(?:CT|RV)-\d+/, named),
    )
}

/** What nobody may conclude from this investigation. */
export function limitsBlock({ desk }: MissionProps, attempt: AttemptView) {
  const always =
    'Os testes rodaram em laboratório local, com dados sintéticos. Produção não foi consultada.'
  const items = [...limitTexts(attempt, desk.catalog.rules(attempt.ticketNumber)), always].map(
    (text) => `<li class="v2-literal">${esc(text)}</li>`,
  )
  return block(
    { id: 'limits', icon: 'circle-alert', title: 'Limites deste resultado' },
    `<ul>${items.join('')}</ul>`,
  )
}
