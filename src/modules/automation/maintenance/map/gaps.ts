import type { Risk } from '../../risk/families.js'
import { compareText } from '../view.js'
import type { GapItem, GapKind, OperationNode, RequirementNode } from './model.js'

/** Next step written for each kind of gap. */
export const NEXT: Record<GapKind, string> = {
  failing: 'Investigue a falha: confira a regra e a tentativa antes de mudar o teste.',
  doubtful: 'Resolva a dúvida da prova: confira entidade, critério e tentativas.',
  'missing-proof': 'Execute o caso e confirme a comparação exigida.',
  'missing-case': 'Crie o caso citado ou corrija o requisito.',
  'no-rule': 'Localize a fonte e cadastre a regra com revisão.',
  'no-requirement': 'Declare o requisito de prova da regra nesta operação.',
  'family-gap': 'Escreva o requisito e o teste da família exigida ou justifique a exceção.',
  'no-plan': 'Inclua a operação no arquivo de risco, com traços e regras.',
}

const KINDS: GapKind[] = [
  'failing',
  'doubtful',
  'missing-proof',
  'missing-case',
  'no-rule',
  'no-requirement',
  'family-gap',
  'no-plan',
]

const RANK: Record<Risk | 'pending', number> = { high: 0, pending: 1, medium: 2, low: 3 }

const requirementsOf = (node: OperationNode): RequirementNode[] =>
  node.rules.flatMap((rule) =>
    rule.cases.flatMap((entry) => entry.steps.flatMap((group) => group.requirements)),
  )

function proofDetails(node: OperationNode): [GapKind, string | null][] {
  const states = requirementsOf(node).map(({ proof }) => proof.state)
  const count = (...wanted: string[]) => states.filter((state) => wanted.includes(state)).length
  const text = (total: number, what: string) => (total ? `${total} requisito(s) ${what}` : null)
  return [
    ['failing', text(count('failed'), 'com falha')],
    ['doubtful', text(count('doubtful'), 'em dúvida')],
    ['missing-proof', text(count('missing', 'not-executed'), 'sem prova')],
  ]
}

function familyDetails(node: OperationNode, names: Map<string, string>) {
  const open = node.families
    .filter((cell) => cell.status === 'gap' && !cell.requirements.length)
    .map((cell) => names.get(cell.family) ?? cell.family)
  return open.length ? 'Famílias exigidas sem prova: ' + open.join(', ') : null
}

function detailsOf(
  node: OperationNode,
  names: Map<string, string>,
  planned: boolean,
): [GapKind, string | null][] {
  const idle = node.families.filter((cell) => cell.status === 'not-assessed').length
  const absent = node.links.missingFromInventory
  return [
    ...proofDetails(node),
    [
      'missing-case',
      absent.length ? 'Requisitos com caso ausente no inventário: ' + absent.join(', ') : null,
    ],
    ['no-rule', node.rules.length ? null : 'Nenhuma regra ligada'],
    ['no-requirement', requirementsOf(node).length ? null : 'Nenhum requisito de prova'],
    ['family-gap', familyDetails(node, names)],
    [
      'no-plan',
      planned ? null : `Sem entrada no arquivo de risco; ${idle} família(s) não avaliada(s)`,
    ],
  ]
}

function levelOf({ classification }: OperationNode): Pick<GapItem, 'level' | 'basis'> {
  const { declared, proposed } = classification
  if (declared) return { level: declared, basis: 'declared' }
  return proposed ? { level: proposed, basis: 'proposed' } : { level: null, basis: 'pending' }
}

function gapsOf(node: OperationNode, names: Map<string, string>, planned: boolean): GapItem[] {
  return detailsOf(node, names, planned).flatMap(([kind, detail]) =>
    detail === null
      ? []
      : [
          {
            anchor: node.anchor,
            operation: node.endpoint ?? node.ids.join(', '),
            ...levelOf(node),
            kind,
            detail,
            next: NEXT[kind],
          },
        ],
  )
}

/** Every open point, grouped by operation: highest risk first, then the worst kind. */
export function gapQueue(
  operations: OperationNode[],
  families: { id: string; label: string }[],
  planned: (node: OperationNode) => boolean,
): GapItem[] {
  const names = new Map(families.map(({ id, label }) => [id, label]))
  return operations
    .map((node) => gapsOf(node, names, planned(node)))
    .filter((items) => items.length)
    .sort(([left], [right]) => {
      if (!left || !right) return 0
      return (
        RANK[left.level ?? 'pending'] - RANK[right.level ?? 'pending'] ||
        KINDS.indexOf(left.kind) - KINDS.indexOf(right.kind) ||
        compareText(left.operation, right.operation)
      )
    })
    .flat()
}
