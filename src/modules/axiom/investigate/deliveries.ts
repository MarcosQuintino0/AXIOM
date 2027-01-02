/** Which commits an investigation compares, what changed between them and where it reaches. */
import type { Extent } from './affected.js'
import { type Change, changesBetween, changesText, type Use, usesOf } from './changes.js'
import { git } from './copies.js'
import { dependentsOf, dependentsText } from './dependents.js'
import { reachesOf, reachText } from './reach.js'

export interface Delivery {
  repository: string
  before: string | undefined
  after: string
}
/** One repository of the product, with its name inside the room and its copy. */
export interface Repository {
  name: string
  short: string
  copy: string
}
export interface Chosen extends Delivery {
  /** What AXIOM decided about the previous version, for the investigator. */
  note: string
}

/** Read `COMMIT`, `BEFORE..AFTER` or the same with the repository before it. */
export async function chosenDelivery(
  text: string,
  alone: boolean,
  repositories: readonly Repository[],
): Promise<Chosen> {
  const [first = '', rest] = text.split(/:(.+)/)
  const named = rest ? repositories.find(({ short }) => short === first) : repositories[0]
  if (!named) throw new Error(`Repositórios: ${repositories.map(({ short }) => short).join(', ')}.`)
  const { name: repository, copy } = named
  const [left = '', right] = (rest ?? first).split('..')
  const idOf = (it: string) =>
    git(copy, 'rev-parse', '--verify', '--end-of-options', `${it}^{commit}`)
  const after = await idOf(right ?? left)
  // The first commit has nothing before it, and a shallow copy does not know what it had.
  if (alone) return { repository, before: undefined, after, note: '' }
  const asked = await idOf(right === undefined ? `${after}^` : left)
  if ((await git(copy, 'rev-list', '--count', `${asked}..${after}`)) === '0')
    throw new Error('A versão anterior já contém a entrega. Confira a ordem dos commits.')
  // What others delivered meanwhile would look like something that this delivery removed.
  const before = await git(copy, 'merge-base', asked, after)
  const note =
    before === asked
      ? ''
      : `\nA versão ${asked.slice(0, 9)} tem mudanças que não estão na entrega. Por isso a anterior é ${before.slice(0, 9)}, de onde a entrega saiu.`
  return { repository, before, after, note }
}

/** What is known before any delivery. */
export const noExtent: Extent = { changes: [], dependents: [], others: [], close: 0 }

/** Everything that changed and every place that uses it, also in the other repositories. */
export async function readDeliveries(
  chosen: readonly Chosen[],
  repositories: readonly Repository[],
): Promise<Extent & { text: string }> {
  const changes: Change[] = []
  const uses: Use[] = []
  const texts: string[] = []
  for (const { repository, before, after, note } of chosen) {
    const found = repositories.find(({ name }) => name === repository)
    if (!before || !found) continue
    const own = await changesBetween(found.copy, before, after, found.short)
    const used = await usesOf(found.copy, after, own)
    const reaches = await reachesOf(found.copy, after, own)
    changes.push(...own)
    uses.push(...used)
    texts.push(
      `Mudanças em ${found.short} (${before.slice(0, 9)}..${after.slice(0, 9)}):${note}\n${changesText(own, used)}`,
      ...(reaches.length
        ? [`O valor novo também entra em linhas que não mudaram:\n${reachText(reaches)}`]
        : []),
    )
  }
  if (!changes.length) return { ...noExtent, text: texts.join('\n\n') }
  const places = repositories.map(({ name, short, copy }) => {
    const commit = chosen.find(({ repository }) => repository === name)?.after ?? 'HEAD'
    return { short, copy, commit }
  })
  const found = await dependentsOf(places, changes, uses)
  // It comes first, because the list of changes may be longer than what one answer shows.
  if (found.dependents.length)
    texts.unshift(
      `Estes arquivos usam os mesmos dados ou funções que mudaram, achados pelo nome. Podem quebrar sem ter mudado:\n${dependentsText(found)}`,
    )
  return { changes, ...found, text: texts.join('\n\n') }
}
