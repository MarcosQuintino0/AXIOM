import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { test } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { reportTasks } from '../../src/modules/automation/maintenance/tasks/index.js'
import { reportRedundancies } from '../../src/modules/automation/maintenance/tasks/redundancies.js'
import { CLIENT, workspace } from '../support/maintenance-fixtures.js'

const ITEM = 'operation:cancelar'

test('serves the index, one sheet and the redundancy candidates by command', async (t) => {
  const work = workspace(t)
  const path = work.request({ changedFiles: [CLIENT] })
  const before = readdirSync(work.root, { recursive: true })
  const run = (...args: string[]) => automationCommand(work.root, ['maintenance', ...args])
  const context = await loadMaintenance(work.root, path)
  assert.deepEqual(await run('tasks', path), await reportTasks(context))
  assert.deepEqual(await run('tasks', path, ITEM), await reportTasks(context, ITEM))
  assert.deepEqual(await run('redundancies', path), reportRedundancies(context))
  await assert.rejects(run('tasks', path, 'operation:outra'), /Não há item/u)
  await assert.rejects(run('tasks', path, ITEM, 'x'), /Expected automation maintenance/u)
  await assert.rejects(run('redundancies', path, 'x'), /Expected automation maintenance/u)
  await assert.rejects(run('tasks'), /Expected automation maintenance/u)
  assert.deepEqual(readdirSync(work.root, { recursive: true }), before)
})
