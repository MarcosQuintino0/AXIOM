import { randomBytes } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { labHome, loadConfig } from './config.js'
import { localHost } from './local.js'
import { acquire, giveBack, type Queue } from './queue.js'
import { type Ask, type Kind, LIMITS, outsiders, SLOTS, sweep } from './rules.js'
import { serverHost } from './server.js'
import { use } from './use.js'

const help = `Uso: npm run lab -- <comando>
  usar     --projeto NOME --memoria MB [opções] -- comando    pede, roda e devolve
  pedir    --projeto NOME --memoria MB [opções]               pede e fica com a vaga
  devolver ID                                                 para os contêineres e libera
  estado                                                      quem usa e quem espera
Opções: --tipo leve|navegador|medicao (leve), --cpus N, --prazo MIN (30), --esperar MIN (60)`

function open(): Queue {
  const config = loadConfig()
  return {
    server: config.server && serverHost(config.server),
    pc: localHost({ folder: labHome() + '/fila', ignore: config.pcIgnore }),
    log: (message) => console.error('[lab] ' + message),
    pause: (ms, signal) => pause(ms, undefined, signal ? { signal } : {}),
  }
}

function positive(value: string | undefined, fallback: number, name: string) {
  const amount = value === undefined ? fallback : Number(value)
  requireThat(Number.isFinite(amount) && amount > 0, 'Valor inválido em --' + name)
  return amount
}

function request(args: string[], held: boolean) {
  const text = { type: 'string' } as const
  const { values } = parseArgs({
    args,
    options: {
      projeto: text,
      memoria: text,
      tipo: text,
      cpus: text,
      prazo: text,
      esperar: text,
    },
  })
  const kind = (values.tipo ?? 'leve') as Kind
  requireThat(Object.hasOwn(SLOTS, kind), '--tipo deve ser leve, navegador ou medicao')
  const project = values.projeto ?? ''
  requireThat(
    /^[a-z0-9][a-z0-9_-]*$/.test(project),
    'Informe --projeto, o nome do projeto Compose (minúsculas, números, - e _)',
  )
  requireThat(values.memoria, 'Informe --memoria, o limite total em MB')
  const wanted: Ask = {
    id: randomBytes(4).toString('hex'),
    kind,
    project,
    memory: positive(values.memoria, 0, 'memoria'),
    cpus: positive(values.cpus, { leve: 1, navegador: 2, medicao: 4 }[kind], 'cpus'),
    since: Date.now(),
    minutes: positive(values.prazo, 30, 'prazo'),
    held,
  }
  requireThat(wanted.memory <= LIMITS.serverMemory, 'Um laboratório tem no máximo 4096 MB')
  return { wanted, waitMs: positive(values.esperar, 60, 'esperar') * 60_000 }
}

async function status(queue: Queue) {
  for (const host of [queue.server, queue.pc]) {
    if (!host) continue
    try {
      const view = await host.transact((snapshot) => {
        const clean = sweep(snapshot)
        const others = outsiders({ ...snapshot, state: clean.state }, host.ignore)
        return { result: { ...clean.state, others: [...others.keys()], free: snapshot.free } }
      })
      console.log(`${host.label}: ${view.free} MB livres`)
      for (const lease of view.active)
        console.log(`  em uso  ${lease.id} ${lease.project} (${lease.kind}, ${lease.memory} MB)`)
      for (const waiter of view.waiting)
        console.log(`  na fila ${waiter.id} ${waiter.project} (${waiter.kind})`)
      for (const name of view.others) console.log('  por fora da fila: ' + name)
    } catch (error) {
      console.log(`${host.label}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

async function giveBackById(queue: Queue, id: string) {
  requireThat(/^[a-f0-9]{8}$/.test(id), 'Informe o ID mostrado por pedir ou estado')
  let failure: unknown
  for (const host of [queue.pc, queue.server]) {
    if (!host) continue
    try {
      if (await giveBack(queue, host, id)) return
    } catch (error) {
      failure = error
    }
  }
  if (failure) throw failure
  queue.log('Não há vaga com esse ID: já foi devolvida ou venceu.')
}

// Detached guard of a slot on this computer, for when the session that took it hangs.
async function guard(queue: Queue, id: string) {
  for (;;) {
    await queue.pause(10_000)
    try {
      const held = await queue.pc.transact((snapshot) => {
        const clean = sweep(snapshot)
        return { change: clean, result: clean.state.active.some((lease) => lease.id === id) }
      })
      if (!held) return await queue.pc.tidy()
    } catch (error) {
      queue.log(String(error))
    }
  }
}

async function main(argv: string[]) {
  const [command = '', ...rest] = argv
  const split = rest.indexOf('--')
  const options = split < 0 ? rest : rest.slice(0, split)
  if (command === 'estado') return status(open())
  if (command === 'devolver') return giveBackById(open(), options[0] ?? '')
  if (command === 'vigiar') return guard(open(), options[0] ?? '')
  if (command === 'pedir') {
    const { wanted, waitMs } = request(options, true)
    const { host, lease } = await acquire(open(), wanted, { waitMs })
    console.log(`Vaga ${lease.id} no ${host.label}, por ${lease.minutes} min.`)
    console.log('Ao terminar: npm run lab -- devolver ' + lease.id)
    return
  }
  if (command !== 'usar') return console.log(help)
  const work = split < 0 ? [] : rest.slice(split + 1)
  requireThat(work.length, 'Informe o comando depois de --')
  const { wanted, waitMs } = request(options, false)
  const config = loadConfig().server
  process.exitCode = await use(open(), wanted, {
    command: work,
    waitMs,
    remote: config ? { ssh: config.ssh, docker: config.docker } : null,
  })
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error('[lab] ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
}
