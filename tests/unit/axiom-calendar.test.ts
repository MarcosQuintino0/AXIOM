import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { calendarDays, dayKey, daysOf } from '../../src/modules/axiom/calendar.js'
import { productSpace } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { automations, type Pipeline } from '../../src/modules/axiom/health.js'
import type { Repository } from '../../src/modules/axiom/products.js'
import { render } from '../../src/modules/axiom/view.js'
import { present } from '../support/fixtures.js'

const project = 'acme/shop-qa'
const hostile = '"><img src=x onerror=alert(1)>'
const silent: Command = () =>
  Promise.resolve({ code: 0, stdout: Buffer.from('{"workflow_runs":[]}'), stderr: '' })

function shop(context: TestContext, command: Command = silent) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-calendar-'))
  const repositories: Repository[] = [{ name: project, host: 'github', role: 'tests', folder: '' }]
  const space = productSpace(
    { id: 'shop', name: 'Shop', base: '', repositories },
    { folder, allowAssistant: false, delay: 1, github: new GitHub(command) },
  )
  context.after(async () => {
    await space.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const page = (query: string) => {
    const html = render(space, new URLSearchParams(query), 'key')
    return html.slice(html.indexOf('<main'), html.indexOf('</main>'))
  }
  return { space, page }
}

/** A moment of the local calendar, so the result does not depend on the time zone. */
function ago(days: number, hour = 1) {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 0, hour)
}
const run = (id: number, status: string, at: Date): Pipeline => ({
  project,
  id,
  number: id,
  status,
  ref: 'main',
  sha: 'a'.repeat(40),
  updated: at.toISOString(),
  started: at.toISOString(),
})

test('each day shows its newest run, and a quiet day is not a day without reading', (t) => {
  const { space } = shop(t)
  const only = () => present(automations(space)[0])
  assert.deepEqual([...new Set(daysOf(only()).map((day) => day.state))], ['unread'])
  space.snapshot.pipelines = [
    run(6, 'running', ago(0)),
    run(5, 'canceled', ago(1)),
    run(4, 'success', ago(2, 9)),
    run(3, 'failed', ago(2, 5)),
    run(2, 'failed', ago(3)),
    run(1, 'success', ago(calendarDays)),
  ]
  const days = daysOf(only())
  assert.equal(days.length, calendarDays)
  assert.deepEqual(
    days.slice(-5).map((day) => day.state),
    ['none', 'fail', 'pass', 'other', 'run'],
  )
  assert.deepEqual(
    present(days.at(-3)).runs.map((item) => item.id),
    [4, 3],
  )
  assert.equal(days.at(-1)?.key, dayKey(new Date()))
  assert.ok(!days.some((day) => day.runs.some((item) => item.id === 1)))
  assert.equal(dayKey('x'), '')
})

test('a full reading says nothing about the days before its oldest run', (t) => {
  const { space, page } = shop(t)
  space.snapshot.pipelines = Array.from({ length: 100 }, (_, position) =>
    run(100 - position, 'success', ago(position < 60 ? 0 : 4)),
  )
  const days = daysOf(present(automations(space)[0]))
  assert.deepEqual(
    days.slice(-6).map((day) => day.state),
    ['unread', 'pass', 'none', 'none', 'none', 'pass'],
  )
  assert.match(page('view=home'), /title="Só as 100 mais recentes foram lidas"/)
})

test('the calendar opens the run of a day, or the list when there are several', (t) => {
  const { space, page } = shop(t)
  space.snapshot.pipelines = [
    run(4, 'success', ago(1, 9)),
    run(3, 'failed', ago(1, 5)),
    run(2, 'failed', ago(2)),
  ]
  const home = page('view=home')
  const several = `?view=history&amp;project=acme%2Fshop-qa&amp;day=${dayKey(ago(1))}`
  assert.ok(home.includes(`class="v2-day" href="${several}"`))
  assert.match(home, /class="v2-day" href="\?view=run&amp;project=acme%2Fshop-qa&amp;id=2"/)
  assert.match(home, /aria-label="[^"]+: passou, 2 execuções"/)
  assert.equal(home.match(/class="v2-day"[^>]*tabindex="0"/g)?.length, 1)
  const day = page(`view=history&project=${project}&day=${dayKey(ago(1))}`)
  assert.ok(day.indexOf('Execução 4<') < day.indexOf('Execução 3<'))
  assert.doesNotMatch(day, /Execução 2</)
  assert.match(day, /view=run&amp;project=acme%2Fshop-qa&amp;id=3/)
  assert.equal(day.match(/<option /g)?.length, calendarDays)
  assert.match(day, /Dia anterior[\s\S]*Próximo dia/)
  const quiet = page(`view=history&project=${project}&day=${dayKey(ago(5))}`)
  assert.match(quiet, /Nenhuma execução neste dia/)
})

test('a day without reading and a wrong address never look like good news', (t) => {
  const { space, page } = shop(t)
  const today = page(`view=history&project=${project}&day=${dayKey(new Date())}`)
  assert.match(today, /Este dia não foi lido/)
  assert.doesNotMatch(today, /tone-pass/)
  space.snapshot.pipelines = [run(1, 'success', ago(0))]
  assert.match(page(`view=history&project=${project}&day=2020-01-01`), /Dia indisponível/)
  const bad = page(`view=history&project=${encodeURIComponent(hostile)}&day=x`)
  assert.match(bad, /Automação não encontrada/)
  assert.doesNotMatch(bad, /<img/)
})

test('the filter keeps only the automations whose newest run failed', (t) => {
  const { space, page } = shop(t)
  space.snapshot.pipelines = [run(2, 'success', ago(0)), run(1, 'failed', ago(1))]
  assert.match(page('view=home&only=fail'), /Nenhuma última execução com falha/)
  space.snapshot.pipelines = [run(3, 'failed', ago(0)), run(2, 'success', ago(1))]
  assert.match(page('view=home&only=fail'), /v2-suite-row[\s\S]*Falhou/)
})

test('a short reading keeps the older runs that were already known', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const asked: string[] = []
  let newest = 150
  const command: Command = (_, args) => {
    const address = args.join(' ')
    asked.push(address)
    const size = Number(/per_page=(\d+)/.exec(address)?.[1])
    const runs = Array.from({ length: size }, (_, position) => ({
      id: newest - position,
      run_number: newest - position,
      head_sha: 'a'.repeat(40),
      head_branch: 'main',
      status: 'completed',
      conclusion: 'success',
      updated_at: '2026-12-01T10:00:00Z',
      run_started_at: '2026-12-01T10:00:00Z',
    }))
    const stdout = Buffer.from(JSON.stringify({ workflow_runs: runs }))
    return Promise.resolve({ code: 0, stdout, stderr: '' })
  }
  const { space } = shop(t, command)
  await space.sync()
  assert.equal(space.snapshot.pipelines.length, 100)
  newest = 153
  t.mock.timers.tick(61_000)
  space.refresh()
  for (let turn = 0; space.snapshot.pipelines[0]?.id !== 153 && turn < 200; turn++) await wait(5)
  const known = space.snapshot.pipelines.map((item) => item.id)
  assert.deepEqual([asked.length, known.length, new Set(known).size], [2, 103, 103])
  assert.match(asked[1] ?? '', /per_page=10\b/)
  // Ten new runs do not touch what was known: the panel reads the whole history again.
  newest = 400
  t.mock.timers.tick(61_000)
  space.refresh()
  for (let turn = 0; asked.length < 4 && turn < 200; turn++) await wait(5)
  await space.sync()
  assert.ok(!space.snapshot.pipelines.some((item) => item.id === 153))
  assert.equal(space.snapshot.pipelines.length, 100)
})
