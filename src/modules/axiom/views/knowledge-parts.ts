/** Pieces shared by the list and the detail of the Knowledge Core. */
import { empty, notice, panel } from '../design/components.js'
import { when } from '../format.js'
import type { KnowledgeReading } from '../knowledge-link.js'
import type { KnowledgeModel, RuleState } from '../knowledge-rules.js'
import { mark } from './setup-parts.js'

const states = {
  divergence: () => mark('warn', 'warn', 'Divergência'),
  hypothesis: () => mark('run', 'ask', 'Hipótese'),
  approved: () => mark('pass', 'check', 'Aprovada'),
}

/** A review state always has a text label as well as an icon. */
export const stateMark = (state: RuleState) => states[state]()

/** Staleness is independent of the last review. */
export const staleMark = (stale: boolean) =>
  stale ? mark('warn', 'clock', 'Regra desatualizada') : ''

/** A day stays the same day in every time zone. Only an instant has a time. */
export function reviewDate(value: string) {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return found ? `${found[3]}/${found[2]}/${found[1]}` : when(value)
}

/** Distinguish synthetic examples from a linked product on every screen. */
export const sampleNotice = ({ sample }: KnowledgeModel) =>
  sample
    ? notice('idle', 'Estas regras e fontes são fictícias e não vieram de nenhuma base.', {
        lead: 'Exemplo sintético.',
        icon: 'flask',
      })
    : ''

/** What to show when there is no base to read. Neither case is a count of zero. */
export function unreadBase(state: Exclude<KnowledgeReading['state'], 'ready'>) {
  if (state === 'failed')
    return notice(
      'warn',
      'Regras e fontes não são mostradas. Confira o arquivo knowledge.json da pasta da AXIOM e o scope.json da base ligada, depois recarregue a página.',
      { lead: 'A base de conhecimento deste produto não foi lida.' },
    )
  return panel(
    'Base não ligada',
    empty({
      title: 'Este produto ainda não tem uma base de conhecimento ligada.',
      text: 'O operador liga a base no arquivo knowledge.json da pasta da AXIOM. O formato está em docs/axiom.md.',
      icon: 'layers',
    }),
  )
}
