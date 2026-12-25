import { randomBytes } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { requireThat } from '../../src/core/shared/assertions.js'
import { labHome, loadConfig, refuseOnServer } from './config.js'
import { localHost } from './local.js'
import { acquire, giveBack, type Queue, transact } from './queue.js'
import { type Ask, type Host, type Kind, outsiders, SLOTS, sweep } from './rules.js'
import { serverHost } from './server.js'
import { use, variables } from './use.js'

const help = `Uso: npm run lab -- <comando>
  usar     --projeto NOME --memoria MB [opções] -- comando    pede, roda e devolve
  pedir    --projeto NOME --memoria MB [opções]               pede e fica com a vaga
  devolver ID                                                 para os contêineres e libera
  estado                                                      quem usa e quem espera
Opções: --tipo leve|navegador|medicao (leve), --cpus N, --prazo MIN (30), --esperar MIN (60)
--prazo e --esperar vão até 240. O pedir só funciona no servidor.`

function open(): Queue {
  const config = loadConfig()
  refuseOnServer(config)
  return {
    server: config.server && serverHost(config.server),
    pc: localHost({ folder: labHome() + '/fila', ignore: config.pcIgnore }),
    log: (message) => console.error('[lab] ' + message),
    pause: (ms, signal) => pause(ms, undefined, signal ? { signal } : {}),
  }
}

function isKind(value: string): value is Kind {
  return Object.hasOwn(SLOTS, value)
}

function positive(value: string | undefined, fallback: number, name: string, max = Infinity) {
  const amount = value === undefined ? fallback : Number(value)
  requireThat(Number.isFinite(amount) && amount > 0, 'Valor inválido em --' + name)
  requireThat(amount <= max, `O máximo de --${name} é ${max}`)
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
  const kind = values.tipo ?? 'leve'
  requireThat(isKind(kind), '--tipo deve ser leve, navegador ou medicao')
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
    minutes: positive(values.prazo, 30, 'prazo', 240),
    held,
  }
  return { wanted, waitMs: positive(values.esperar, 60, 'esperar', 240) * 60_000 }
}

async function describe(queue: Queue, host: Host) {
  const view = await transact(queue, host, (snapshot) => {
    // Looking at the queue also cleans it.
    const clean = sweep(snapshot)
    const containers = snapshot.containers.filter((item) => !clean.stop.includes(item.project))
    const others = outsiders({ ...snapshot, containers, state: clean.state }, host.ignore)
    const view = { ...clean.state, others: [...others.keys()], free: snapshot.free }
    return { change: clean, result: view }
  })
  return [
    `${host.label}: ${view.free} MB livres`,
    ...view.active.map(
      (lease) => `  em uso  ${lease.id} ${lease.project} (${lease.kind}, ${lease.memory} MB)`,
    ),
    ...view.waiting.map((waiter) => `  na fila ${waiter.id} ${waiter.project} (${waiter.kind})`),
    ...view.others.map((name) => '  por fora da fila: ' + name),
  ].join('\n')
}

async function status(queue: Queue) {
  for (const host of [queue.server, queue.pc]) {
    if (!host) continue
    try {
      console.log(await describe(queue, host))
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

function remoteOf() {
  const config = loadConfig().server
  return config && { ssh: config.ssh, docker: config.docker }
}

async function hold(options: string[]) {
  const { wanted, waitMs } = request(options, true)
  const slot = await acquire(open(), wanted, { waitMs })
  const { host, lease } = slot
  console.log(`Vaga ${lease.id} no ${host.label}, por ${lease.minutes} min.`)
  for (const [name, value] of Object.entries(variables(slot, remoteOf())))
    console.log(`${name}=${value}`)
  console.log('Ao terminar: npm run lab -- devolver ' + lease.id)
}

async function wrap(options: string[], work: string[]) {
  requireThat(work.length, 'Informe o comando depois de --')
  const { wanted, waitMs } = request(options, false)
  process.exitCode = await use(open(), wanted, { command: work, waitMs, remote: remoteOf() })
}

async function main(argv: string[]) {
  const [command = '', ...rest] = argv
  const split = rest.indexOf('--')
  const options = split < 0 ? rest : rest.slice(0, split)
  const commands: Record<string, () => Promise<void>> = {
    usar: () => wrap(options, split < 0 ? [] : rest.slice(split + 1)),
    pedir: () => hold(options),
    devolver: () => giveBackById(open(), options[0] ?? ''),
    estado: () => status(open()),
    vigiar: () => guard(open(), options[0] ?? ''),
  }
  const action = Object.hasOwn(commands, command) ? commands[command] : undefined
  if (action) await action()
  else console.log(help)
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error('[lab] ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
}
