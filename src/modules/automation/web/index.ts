import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { requireThat as check } from '../../../core/shared/assertions.js'
import { PLAN_FILE } from './files.js'

const USAGE =
  'Expected web create DIRECTORY NAME [--endereco http://127.0.0.1:PORT] [--com-banco] | web check SUITE | web prove SUITE' +
  ' [--rodadas 3] [--processos 4] [--sabotagens 8] [--so check,rodadas,sabotagem] [--casos ID,ID] [--do-zero]'

const PHASES = ['check', 'rodadas', 'sabotagem'] as const

function count(value: string | undefined, fallback: number, name: string) {
  const number = value === undefined ? fallback : Number(value)
  check(Number.isInteger(number) && number >= 1 && number <= 50, `Invalid --${name}: ${value}`)
  return number
}

function phases(value: string | undefined) {
  const chosen = value?.split(',') ?? [...PHASES]
  check(
    chosen.every((item) => PHASES.some((phase) => phase === item)),
    USAGE,
  )
  return new Set(chosen)
}

function suiteDirectory(root: string, path: string | undefined) {
  check(path, USAGE)
  const suite = resolve(root, path)
  check(existsSync(join(suite, PLAN_FILE)), `Not a web suite (${PLAN_FILE} is missing): ${suite}`)
  return suite
}

async function proveCommand(root: string, args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      rodadas: { type: 'string' },
      processos: { type: 'string' },
      sabotagens: { type: 'string' },
      so: { type: 'string' },
      casos: { type: 'string' },
      'do-zero': { type: 'boolean' },
    },
  })
  check(positionals.length === 1, USAGE)
  const { proveSuite } = await import('./prove/index.js')
  const result = await proveSuite(suiteDirectory(root, positionals[0]), {
    rounds: count(values.rodadas, 3, 'rodadas'),
    workers: count(values.processos, 4, 'processos'),
    limit: count(values.sabotagens, 8, 'sabotagens'),
    phases: phases(values.so),
    only: values.casos?.split(','),
    fresh: values['do-zero'] === true,
  })
  if (result.veredito === 'reprovado') process.exitCode = 1
  return JSON.stringify(result, null, 1)
}

/** Commands for web screen suites: create the model, check it and prove that it detects defects. */
export async function webCommand(root: string, args: string[]): Promise<unknown> {
  const [action, ...parameters] = args
  if (action === 'prove') return proveCommand(root, parameters)
  if (action === 'create') {
    const { values, positionals } = parseArgs({
      args: parameters,
      allowPositionals: true,
      options: { 'com-banco': { type: 'boolean' }, endereco: { type: 'string' } },
    })
    const [directory, name] = positionals
    check(positionals.length === 2 && directory && name, USAGE)
    const { createSuite } = await import('./create.js')
    return createSuite(resolve(root, directory), name, {
      database: values['com-banco'] === true,
      ...(values.endereco && { address: values.endereco.replace(/\/$/, '') }),
    })
  }
  check(action === 'check' && parameters.length === 1, USAGE)
  const { checkSuite } = await import('./check/index.js')
  const report = checkSuite(suiteDirectory(root, parameters[0]))
  if (report.status === 'bloqueado') process.exitCode = 1
  return report
}
