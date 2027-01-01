/*
 * What the investigator may have left out. It is shown once, after the first opinion, because what
 * comes before the investigation narrows it. Nothing here is an obligation: the review has its own.
 */
import { fitTexts, type Keep, resultText } from './answer.js'
import type { Opinion } from './opinion.js'
import { failures, regressions, type TestResult } from './review.js'
import type { Rule } from './rules.js'

/** A search has no change to follow, so these say where a screen that looks fine usually breaks. */
const ofSearches = [
  'cada campo com texto difícil, relido depois de salvar: acento, aspas, < e &, só espaços, muito longo e vazio',
  'o que a tela mostra e oferece bate com o que o sistema aceita, em cada situação do dado',
  'a mesma coisa duas vezes: salvar de novo, item ou pessoa repetida, pedido enviado outra vez',
  'voltar atrás: desfazer, cancelar, excluir e reabrir, e o que dependia disso',
  'as bordas: começo e fim exatos, zero, máximo, virada do dia e do mês',
  'quem pode e quem não pode fazer cada ação, pela tela e pelo serviço',
]

/** Letters for the tests with news, because the rules and the review come in the same answer. */
const longestNews = 14_000

const listed = (title: string, lines: readonly string[]) =>
  lines.length ? [`${title}\n${lines.map((line) => `- ${line}`).join('\n')}`] : []

/** A test that also stops or fails in the previous version says nothing about this delivery. */
const isNews = (result: TestResult) => {
  const { before, after, differences } = result
  return (
    differences.length > 0 ||
    regressions(result).length > 0 ||
    Boolean(after.error && before && !before.error)
  )
}

/** Only what came out different, what fails in both versions and what could not run. */
function savedText(results: readonly TestResult[], keep: Keep) {
  const news = results.filter(isNews)
  const others = results.filter((it) => !news.includes(it))
  const stopped = others.filter(({ after }) => after.error)
  const old = others.filter((it) => !it.after.error && failures(it).length)
  const calm = others.length - stopped.length - old.length
  // Nothing new is worth a turn of the investigator. The report tells how many ran.
  if (calm === results.length) return []
  const alone = !results.some(({ before }) => before)
  return [
    `A AXIOM rodou ${alone ? 'na versão entregue, sem a anterior para comparar,' : 'nas duas versões'} os testes guardados de outras investigações que passam por aqui. Total: ${results.length}. Passaram e responderam igual: ${calm}.`,
    ...(news.length
      ? [
          `Estes mostraram diferença. Se é defeito, acuse com a prova do próprio teste guardado:\n${fitTexts(
            news.map((it) => ({ id: it.id, text: resultText(it) })),
            keep,
            longestNews,
          )}`,
        ]
      : []),
    ...listed(
      alone
        ? 'Estes falham na entregue. Veja se é defeito ou se o teste ficou velho:'
        : 'Estes falham nas duas versões, então podem ser defeitos que já existiam:',
      old.map((it) => {
        const names = [...new Set(failures(it).map(({ name }) => name))]
        return `${it.id} · ${it.title}: ${names.join('; ')}`
      }),
    ),
    ...listed(
      'Estes não chegaram ao fim, e nada foi comparado:',
      stopped.map(({ id, title, after }) => `${id} · ${title}: ${after.error.slice(0, 200)}`),
    ),
  ]
}

export interface Missing {
  kind: Opinion['kind']
  /** Tests of other investigations that AXIOM ran now. */
  saved: readonly TestResult[]
  rules: readonly Rule[]
  /** How many other rules are also near. */
  others: number
  keep: Keep
}

/** The whole text, or empty when there is nothing to show. */
export function secondLook({ kind, saved, rules, others, keep }: Missing) {
  const more = others ? [`e mais ${others} trechos parecidos na documentação`] : []
  const parts = [
    ...savedText(saved, keep),
    ...listed(
      'Regras ligadas a este caso que você não citou. Confira as que puderem estar quebradas:',
      [
        ...rules.map(({ file, line, title, text }) => {
          return `${file}:${line} ${title} · ${text.replaceAll(/\s+/g, ' ').slice(0, 500)}`
        }),
        ...more,
      ],
    ),
    ...listed(
      'Onde casos parecidos costumam quebrar. Teste o que existe aqui e você ainda não testou:',
      kind === 'busca' ? ofSearches : [],
    ),
  ]
  return parts.join('\n\n')
}
