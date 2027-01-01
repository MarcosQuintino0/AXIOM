/*
 * What the investigator may have left out. It is shown once, after the first opinion, because what
 * comes before the investigation narrows it. Nothing here is an obligation: the review has its own.
 */
import { resultText } from './answer.js'
import { judges, type Opinion } from './opinion.js'
import type { Reach } from './reach.js'
import { failures, regressions, type TestResult } from './review.js'
import type { Rule } from './rules.js'

/** A new option is usually tested alone, and it breaks together with what was already there. */
const ofDeliveries = [
  'o que é novo junto com os outros campos que a mesma ação já aceitava, em cada caso ou destino que o pedido cita',
  'o que é novo em um dado fora do estado comum: já concluído, vazio, repetido ou sem o padrão',
  'o que é novo em outra ordem, duas vezes seguidas ou com vários itens de uma vez',
]
/** A search has no change to follow, so these say where a screen that looks fine usually breaks. */
const ofSearches = [
  'cada campo com texto difícil, relido depois de salvar: acento, aspas, < e &, só espaços, muito longo e vazio',
  'o que a tela mostra e oferece bate com o que o sistema aceita, em cada situação do dado',
  'a mesma coisa duas vezes: salvar de novo, item ou pessoa repetida, pedido enviado outra vez',
  'voltar atrás: desfazer, cancelar, excluir e reabrir, e o que dependia disso',
  'as bordas: começo e fim exatos, zero, máximo, virada do dia e do mês',
  'quem pode e quem não pode fazer cada ação, pela tela e pelo serviço',
]
const shownPlaces = 8

/** Questions that are worth asking of any request of this kind. */
export function reminders(
  kind: Opinion['kind'],
  reaches: readonly Pick<Reach, 'file' | 'names'>[],
): string[] {
  if (kind === 'busca') return ofSearches
  if (!judges(kind)) return []
  const places = reaches
    .slice(0, shownPlaces)
    .map(({ file, names }) => `${names.join(', ')} em ${file.split('/').at(-1)}`)
  const more = reaches.length - places.length
  if (more > 0) places.push(`e mais ${more} arquivos da lista do ambiente`)
  return places.length
    ? [
        ...ofDeliveries,
        `o que não mudou no código e recebe um valor calculado de outro jeito, no caso em que o antigo e o novo mais se afastam: ${places.join('; ')}`,
      ]
    : ofDeliveries
}

const listed = (title: string, lines: readonly string[]) =>
  lines.length ? [`${title}\n${lines.map((line) => `- ${line}`).join('\n')}`] : []

/** A test that also stops or fails in the previous version says nothing about this delivery. */
const isNews = (result: TestResult) => {
  const { before, after, differences } = result
  return (
    differences.length > 0 ||
    regressions(result).length > 0 ||
    Boolean(after.error && !before?.error)
  )
}

/** Only what came out different, what fails in both versions and what could not run. */
function savedText(results: readonly TestResult[]) {
  if (!results.length) return []
  const news = results.filter(isNews)
  const others = results.filter((it) => !news.includes(it))
  const stopped = others.filter(({ after }) => after.error)
  const old = others.filter((it) => !it.after.error && failures(it).length)
  const calm = others.length - stopped.length - old.length
  return [
    `A AXIOM rodou nas duas versões os testes guardados de outras investigações que passam por aqui. Total: ${results.length}. Passaram e responderam igual: ${calm}.`,
    ...(news.length
      ? [
          `Estes mostraram diferença. Se é defeito, acuse com a prova do próprio teste guardado:\n${news.map((it) => resultText(it)).join('\n\n')}`,
        ]
      : []),
    ...listed(
      'Estes falham nas duas versões, então podem ser defeitos que já existiam:',
      old.map((it) => {
        const names = [...new Set(failures(it).map(({ name }) => name))]
        return `${it.id} · ${it.title}: ${names.join('; ')}`
      }),
    ),
    ...listed(
      'Estes pararam nas duas versões, e nada foi comparado:',
      stopped.map(({ id, title, after }) => `${id} · ${title}: ${after.error.slice(0, 200)}`),
    ),
  ]
}

export interface Missing {
  opinion: Opinion
  /** Tests of other investigations that AXIOM ran now. */
  saved: readonly TestResult[]
  rules: readonly Rule[]
  /** How many other rules are also near. */
  others: number
  reaches: readonly Reach[]
}

/** The whole text, or empty when there is nothing to show. */
export function secondLook({ opinion, saved, rules, others, reaches }: Missing) {
  const open = [
    ...opinion.untested,
    ...opinion.suspicions.map(({ title, why }) => `suspeita: ${title}${why && `. ${why}`}`),
  ]
  const more = others ? [`e mais ${others} trechos parecidos na documentação`] : []
  const parts = [
    ...listed(
      'Você deixou isto em aberto. O que dá para testar aqui, teste agora. Se é um problema que você viu, ele é defeito com prova ou suspeita, e não "não testado":',
      open,
    ),
    ...savedText(saved),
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
      reminders(opinion.kind, reaches),
    ),
  ]
  return parts.join('\n\n')
}
