/*
 * What the investigator may have left out. It is shown once, after the first opinion, because what
 * comes before the investigation narrows it. Nothing here is an obligation: the review has its own.
 */
import { fitTexts, type Keep, resultText } from './answer.js'
import type { Suspicion } from './opinion.js'
import { failures, regressions, type TestResult } from './review.js'
import type { Rule } from './rules.js'

/** Letters for the tests with news, because the rules and the review come in the same answer. */
const longestNews = 14_000
/** Files of a large change. The whole list came with the versions. */
const mostRecent = 40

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
  suspicions: readonly Suspicion[]
  /** Recent changes that the opinion does not mention, when there is no delivery to judge. */
  recent: readonly string[]
  /** Tests of other investigations that AXIOM ran now. */
  saved: readonly TestResult[]
  rules: readonly Rule[]
  /** How many other rules are also near. */
  others: number
  keep: Keep
}

/** The whole text, or empty when there is nothing to show. */
export function secondLook({ suspicions, recent, saved, rules, others, keep }: Missing) {
  const more = others ? [`e mais ${others} trechos parecidos na documentação`] : []
  const parts = [
    ...listed(
      'Isto ficou como suspeita. Se é do pedido e há outro caminho para testar, como os mesmos pedidos no servidor no lugar da tela, teste agora:',
      suspicions.filter(({ blocked }) => blocked).map((it) => `${it.title}: ${it.blocked}`),
    ),
    ...listed(
      'Isto mudou na última versão e não está em "alcance". Se é da área pedida, ache o caso em que a versão anterior e a nova respondem diferente:',
      recent.length > mostRecent
        ? [...recent.slice(0, mostRecent), `e mais ${recent.length - mostRecent} arquivos`]
        : recent,
    ),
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
  ]
  return parts.join('\n\n')
}
