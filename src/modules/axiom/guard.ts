import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { type Command, run } from './command.js'

/** What Git accepts in one local clone. */
export interface Guard {
  commit: 'blocked' | 'allowed'
  push: 'blocked' | 'allowed'
}

const refused = 'bloqueado-pelo-axiom://'
const rewrite = `url.${refused}.pushInsteadOf`
const previous = 'axiom.previousHooksPath'
/** Branches may move to commits that already exist on a remote, so pull and switch still work. */
const hook = `#!/bin/sh
[ "$1" = prepared ] || exit 0
while read -r old new ref; do
  case "$ref" in HEAD | refs/heads/*) ;; *) continue ;; esac
  case "$new" in *[!0-9a-f]* | '') continue ;; esac
  case "$new" in *[!0]*) ;; *) continue ;; esac
  [ -n "$(git for-each-ref --count=1 --contains "$new" refs/remotes refs/tags 2>/dev/null)" ] && continue
  echo 'Commit bloqueado pela AXIOM neste repositorio. Libere em Repositorios.' >&2
  exit 1
done
`

/** Writes the hook in the AXIOM folder. The clone only receives local Git settings. */
function hooksFolder(home: string) {
  const folder = join(home, 'hooks')
  const file = join(folder, 'reference-transaction')
  mkdirSync(folder, { recursive: true })
  writeFileSync(file, hook)
  chmodSync(file, 0o755)
  return folder.replaceAll('\\', '/')
}

/** Blocks commit and push in clones chosen by the operator, for people and for AI alike. */
export class Gate {
  constructor(
    private readonly home: string,
    private readonly command: Command = run,
  ) {}

  /** The real state, read from the clone each time. */
  async read(folder: string): Promise<Guard> {
    await this.check(folder)
    const hooks = await this.get(folder, 'core.hooksPath')
    const urls = await this.all(folder, rewrite)
    const pushUrl = await this.get(folder, 'remote.origin.pushurl')
    return {
      commit: hooks && hooks === this.expected() ? 'blocked' : 'allowed',
      push: urls.includes('https://') && !pushUrl ? 'blocked' : 'allowed',
    }
  }
  async apply(folder: string, wanted: Guard) {
    const now = await this.read(folder)
    if (wanted.commit !== now.commit) {
      if (wanted.commit === 'blocked') await this.blockCommit(folder)
      else await this.allowCommit(folder)
    }
    if (wanted.push !== now.push) {
      if (wanted.push === 'blocked') await this.blockPush(folder)
      else await this.git(folder, ['config', '--local', '--unset-all', rewrite], [0, 5])
    }
    const result = await this.read(folder)
    if (result.commit !== wanted.commit || result.push !== wanted.push)
      throw new Error('A trava não ficou como pedido. Confira a configuração do Git nesta pasta.')
    return result
  }
  private expected() {
    return join(this.home, 'hooks').replaceAll('\\', '/')
  }
  private async blockCommit(folder: string) {
    const own = await this.get(folder, 'core.hooksPath')
    if (own) await this.git(folder, ['config', '--local', previous, own])
    await this.git(folder, ['config', '--local', 'core.hooksPath', hooksFolder(this.home)])
  }
  private async allowCommit(folder: string) {
    const own = await this.get(folder, previous)
    if (own) await this.git(folder, ['config', '--local', 'core.hooksPath', own])
    else await this.git(folder, ['config', '--local', '--unset-all', 'core.hooksPath'], [0, 5])
    await this.git(folder, ['config', '--local', '--unset-all', previous], [0, 5])
  }
  private async blockPush(folder: string) {
    if (await this.get(folder, 'remote.origin.pushurl'))
      throw new Error(
        'Esta pasta tem um endereço de push próprio. Remova o pushurl e tente de novo.',
      )
    const remote = await this.get(folder, 'remote.origin.url')
    const addresses = [
      'https://',
      'http://',
      'ssh://',
      'git@',
      'file://',
      ...(remote ? [remote] : []),
    ]
    await this.git(folder, ['config', '--local', '--unset-all', rewrite], [0, 5])
    for (const address of addresses)
      await this.git(folder, ['config', '--local', '--add', rewrite, address])
  }
  /** Only the top folder of a clone: a parent repository must never be changed by mistake. */
  private async check(folder: string) {
    const top = await this.command('git', ['-C', folder, 'rev-parse', '--show-cdup'])
    if (top.code !== 0 || top.stdout.toString('utf8').trim())
      throw new Error('Esta pasta não é a raiz de um repositório Git.')
  }
  private async all(folder: string, key: string) {
    const out = await this.git(folder, ['config', '--local', '--get-all', key], [0, 1])
    return out.split('\n').filter(Boolean)
  }
  private async get(folder: string, key: string) {
    return (await this.all(folder, key)).at(-1) ?? ''
  }
  private async git(folder: string, args: string[], accepted = [0]) {
    const result = await this.command('git', ['-C', folder, ...args])
    if (!accepted.includes(result.code)) throw new Error('O Git recusou a mudança nesta pasta.')
    return result.stdout.toString('utf8').trim()
  }
}
