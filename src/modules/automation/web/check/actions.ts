import type { Plan } from '../plan.js'
import { blocker, type Issue } from './model.js'

/** Verbs of the same action. A rule that names one needs a case that names one. */
const ACTIONS = [
  { name: 'editar', words: /(?<!\p{L})(?:edit|ediç|alter|atualiz)/iu },
  { name: 'excluir', words: /(?<!\p{L})(?:exclu|remo[vç]|apag|delet)/iu },
  { name: 'cancelar', words: /(?<!\p{L})cancel/iu },
]

/** Text literals that end with a case ID: the title of a test or of a table row. */
const TITLE = /(['"`])((?:(?!\1).)*\[[A-Z][\w-]*-\d+\])\1/g

/** A rule that says "criar ou editar" is only half covered when no test edits. */
export function checkActions(plan: Plan, specs: { text: string }[]): Issue[] {
  const titles = specs.flatMap(({ text }) =>
    [...text.matchAll(TITLE)].map(([, , title]) => title ?? ''),
  )
  const answers = [
    ...plan.perguntas.map(({ duvida, impacto }) => `${duvida} ${impacto}`),
    ...plan.semTeste.map(({ motivo }) => motivo),
  ]
  const covered = [...titles, ...answers].join('\n')
  return plan.regras.flatMap(({ id, trecho }) =>
    ACTIONS.filter(({ words }) => words.test(trecho) && !words.test(covered)).map(({ name }) =>
      blocker(
        'acao-sem-caso',
        `${id}: ${name}`,
        `O trecho fala em ${name} e nenhum título de teste cita essa ação. ` +
          'Crie o caso, abra pergunta ou explique em "semTeste" por que ela fica de fora.',
      ),
    ),
  )
}
