import { isAbsolute, resolve } from 'node:path'

import { type Command, run } from './command.js'
import { locks, previous, writeHooks } from './hooks.js'

/** What Git accepts in one local clone. */
export interface Guard {
  commit: 'blocked' | 'allowed'
  push: 'blocked' | 'allowed'
}

const refused = 'bloqueado-pelo-axiom://'
const rewrite = `url.${refused}.pushInsteadOf`

/** Blocks commit and push in clones chosen by the operator, for people and for AI alike. */
export class Gate {
  private readonly home: string
  constructor(
    home: string,
    private readonly command: Command = run,
  ) {
    // Git would read a relative path from the clone, not from the AXIOM folder.
    this.home = resolve(home)
  }

  /** The real state, read from the clone each time. */
  async read(folder: string): Promise<Guard> {
    await this.check(folder)
    // The effective value, because a worktree setting wins over the local one.
    const hooks = await this.git(folder, ['config', '--get', 'core.hooksPath'], [0, 1])
    return {
      commit: isAbsolute(hooks) && locks(hooks) ? 'blocked' : 'allowed',
      push: (await this.refusesPush(folder)) ? 'blocked' : 'allowed',
    }
  }
  /** Asks Git itself where each remote would push, so any other setting is taken into account. */
  private async refusesPush(folder: string) {
    const rules = await this.command('git', [
      '-C',
      folder,
      'config',
      '--local',
      '--get-all',
      rewrite,
    ])
    if (rules.code !== 0) return false
    for (const remote of (await this.git(folder, ['remote'])).split('\n').filter(Boolean)) {
      const urls = await this.git(folder, ['remote', 'get-url', '--push', '--all', remote])
      if (!urls.split('\n').every((url) => url.startsWith(refused))) return false
    }
    return true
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
  private async blockCommit(folder: string) {
    const own = await this.get(folder, 'core.hooksPath')
    const folderOfHooks = writeHooks(this.home)
    if (own && own !== folderOfHooks) await this.git(folder, ['config', '--local', previous, own])
    else if (!own) await this.git(folder, ['config', '--local', '--unset-all', previous], [0, 5])
    await this.git(folder, ['config', '--local', 'core.hooksPath', folderOfHooks])
  }
  private async allowCommit(folder: string) {
    const own = await this.get(folder, previous)
    if (own) await this.git(folder, ['config', '--local', 'core.hooksPath', own])
    else await this.git(folder, ['config', '--local', '--unset-all', 'core.hooksPath'], [0, 5])
    await this.git(folder, ['config', '--local', '--unset-all', previous], [0, 5])
  }
  private async blockPush(folder: string) {
    const settings = String.raw`^remote\..*\.(push)?url$`
    const out = await this.git(folder, ['config', '--local', '--get-regexp', settings], [0, 1])
    const remotes = out.split('\n').filter(Boolean)
    if (remotes.some((line) => /^\S+\.pushurl /.test(line)))
      throw new Error(
        'Esta pasta tem um endereço de push próprio. Remova o pushurl e tente de novo.',
      )
    // The empty prefix matches every address. The full ones win over rules of the global settings.
    const addresses = ['', ...remotes.map((line) => line.slice(line.indexOf(' ') + 1))]
    await this.git(folder, ['config', '--local', '--unset-all', rewrite], [0, 5])
    for (const address of new Set(addresses))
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
