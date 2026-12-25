import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const file = 'reference-transaction'
const marker = 'Commit bloqueado pela AXIOM'
/** Setting of the clone that keeps the hooks folder it had before the lock. */
export const previous = 'axiom.previousHooksPath'

/** Refuses commits that no branch, tag or remote has yet, so pull, stash and switch still work. */
const lock = `#!/bin/sh
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
  case "$ref" in HEAD | refs/heads/*) ;; *) continue ;; esac
  case "$new" in *[!0-9a-f]* | '') continue ;; esac
  case "$new" in *[!0]*) ;; *) continue ;; esac
  [ -n "$(git for-each-ref --count=1 --contains "$new" refs/heads refs/remotes refs/tags 2>/dev/null)" ] && continue
  echo '${marker} neste repositorio. Libere em Repositorios.' >&2
  exit 1
done
`
/** Hooks that the clone already had, such as husky or Git LFS, keep running. */
const forward = (name: string) => `#!/bin/sh
own=$(git config --local --type=path --get ${previous} || git config --global --type=path --get core.hooksPath || echo "$(git rev-parse --git-common-dir)/hooks")
[ -x "$own/${name}" ] || exit 0
exec "$own/${name}" "$@"
`
const forwarded = [
  'applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit prepare-commit-msg',
  'commit-msg post-commit pre-rebase post-checkout post-merge pre-push post-rewrite',
]
  .join(' ')
  .split(' ')

/** Writes the hooks in the AXIOM folder. The clone only receives local Git settings. */
export function writeHooks(home: string) {
  const folder = join(home, 'hooks')
  mkdirSync(folder, { recursive: true })
  const files = [[file, lock], ...forwarded.map((name) => [name, forward(name)])]
  for (const [name = '', body = ''] of files) {
    writeFileSync(join(folder, name), body)
    chmodSync(join(folder, name), 0o755)
  }
  return folder.replaceAll('\\', '/')
}

/** Whether this hooks folder really has a lock, made by this or by another AXIOM folder. */
export function locks(folder: string) {
  const path = join(folder, file)
  return existsSync(path) && readFileSync(path, 'utf8').includes(marker)
}
