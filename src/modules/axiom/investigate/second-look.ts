/*
 * What the investigator may have left out. It is shown once, after the first opinion, because what
 * comes before the investigation narrows it. Nothing here is an obligation: the review has its own.
 */
import { isDeepStrictEqual } from 'node:util'

import { fitTexts, type Keep, resultText } from './answer.js'
import type { Change } from './changes.js'
import { failures, regressions, type TestResult, twin } from './review.js'
import type { Rule } from './rules.js'

/** Letters for the tests with news, because the rules and the review come in the same answer. */
const longestNews = 14_000
/** Files of a large change. The whole list came with the versions. */
const mostFiles = 40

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

const answersApart = (result: TestResult) =>
  result.after.checks.some((check) => {
    const old = twin(result, check)
    return old && (old.passed !== check.passed || !isDeepStrictEqual(old.got, check.got))
  })

/** The change is there and nobody saw what it does: every check answered the same in both versions. */
function silentText(own: readonly TestResult[], changes: readonly Change[]) {
  const main = changes.filter(({ test, generated }) => !test && !generated)
  if (!main.length || !own.some(({ before }) => before) || own.some(answersApart)) return []
  const files = main.slice(0, mostFiles).map(({ file, functions }) => {
    return functions.length ? `${file}: ${functions.join(', ')}` : file
  })
  return [
    ...listed(
      'Nenhuma verificação sua respondeu diferente nas duas versões, então o efeito desta mudança ainda não apareceu:',
      main.length > mostFiles ? [...files, `e mais ${main.length - mostFiles} arquivos`] : files,
    ),
    'Releia a mudança e ache o estado ou a entrada em que ela age. Se ela não for deste assunto, ou se o efeito não der para ver aqui, diga isso em `nao_testado`.',
  ]
}

export interface Missing {
  /** Tests of this investigation. */
  own: readonly TestResult[]
  /** What the delivered version changed, or nothing when the request is not about a version. */
  changes: readonly Change[]
  /** Tests of other investigations that AXIOM ran now. */
  saved: readonly TestResult[]
  rules: readonly Rule[]
  /** How many other rules are also near. */
  others: number
  keep: Keep
}

/** The whole text, or empty when there is nothing to show. */
export function secondLook({ own, changes, saved, rules, others, keep }: Missing) {
  const more = others ? [`e mais ${others} trechos parecidos na documentação`] : []
  const parts = [
    ...silentText(own, changes),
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
