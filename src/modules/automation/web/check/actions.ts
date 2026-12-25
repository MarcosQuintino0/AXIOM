import type { Plan } from '../plan.js'
import { blocker, type Issue } from './model.js'

/** The verb itself, or its passive form after "ser": "pode ser cancelado". */
function action(verb: string, participle: string) {
  return new RegExp(
    `(?<!\\p{L})(?:${verb}|(?:ser|é|são|sejam?|for|forem)\\s+(?:${participle}))(?!\\p{L})`,
    'iu',
  )
}

/**
 * Verbs of the same action. A rule that names one needs a case that names one. In the rule only the
 * action counts: "pedidos cancelados" and "exclusivo" do not ask for a case.
 */
const ACTIONS = [
  {
    name: 'editar',
    asked: action(
      'edit[aá]r?|edit(?:am|em?|ando)|ediç(?:ão|ões)|alter[aá]r?|alter(?:am|em?|ando)|alteraç(?:ão|ões)|atualiz[aá]r?|atualiz(?:am|em?|ando)|atualizaç(?:ão|ões)',
      '(?:edit|alter|atualiz)ad[oa]s?',
    ),
    words: /(?<!\p{L})(?:edit|ediç|alter|atualiz)/iu,
  },
  {
    name: 'excluir',
    asked: action(
      'exclu(?:ir?|í|em|am?|indo)|exclus(?:ão|ões)|remov(?:er?|ê|em|am?|endo)|remoç(?:ão|ões)|apag(?:ar?|á|am|uem?|ando)|delet(?:ar?|á|am|em?|ando)',
      '(?:excluí|removi|apaga|deleta)d[oa]s?',
    ),
    words: /(?<!\p{L})(?:exclu|remo[vç]|apag|delet)/iu,
  },
  {
    name: 'cancelar',
    asked: action('cancel(?:ar?|á|am|em?|ando)|cancelamentos?', 'cancelad[oa]s?'),
    words: /(?<!\p{L})cancel/iu,
  },
]

/** The first argument of each `test(...)`: what the reader sees as the title. */
const TITLE = /\btest\(\s*(['"`])((?:(?!\1).)*)\1/g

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
    ACTIONS.filter(({ asked, words }) => asked.test(trecho) && !words.test(covered)).map(
      ({ name }) =>
        blocker(
          'acao-sem-caso',
          `${id}: ${name}`,
          `O trecho fala em ${name} e nenhum título de teste cita essa ação. ` +
            'Crie o caso, abra pergunta ou explique em "semTeste" por que ela fica de fora.',
        ),
    ),
  )
}
