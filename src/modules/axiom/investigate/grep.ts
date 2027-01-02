/** Search many names at once in one version of a repository. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { gitResult } from './copies.js'

/** Names in one expression. Git reads the code once for each expression, so one name in each is slow. */
const together = 500

/**
 * The lines of `git grep`, each one after `COMMIT:`. A name is an expression. They go in a file,
 * because a large delivery has more of them than one command line takes.
 */
export async function linesWith(
  copy: string,
  commit: string,
  names: readonly string[],
  ...options: string[]
): Promise<string[]> {
  if (!names.length) return []
  const list = join(copy, '.git', 'axiom-nomes')
  const lines = Array.from({ length: Math.ceil(names.length / together) }, (_, at) =>
    names.slice(at * together, (at + 1) * together).join('|'),
  )
  writeFileSync(list, lines.join('\n') + '\n')
  // One line of a compressed file may have the whole program.
  const searched = ['-f', list, commit, '--', ':(exclude)*.min.*']
  const found = await gitResult(copy, 'grep', '-I', '-w', '-E', ...options, ...searched)
  // It ends with 1 when nothing was found.
  if (found.code !== 0 && found.code !== 1)
    throw new Error(`A busca no código não funcionou: ${found.stderr.trim().slice(0, 300)}`)
  return found.stdout
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(commit.length + 1))
}
