import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { Center } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const run = {
  id: 7,
  run_number: 7,
  head_sha: 'a'.repeat(40),
  head_branch: 'main',
  status: 'completed',
  conclusion: 'success',
  updated_at: '2026-12-01T10:00:00Z',
  run_started_at: '2026-12-01T10:00:00Z',
}

test('a reading in progress never brings back a repository that moved', async (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-moved-'))
  const lab = await laboratory()
  const held: (() => void)[] = []
  let slow = false
  const command: Command = async () => {
    if (slow) await new Promise<void>((resolve) => held.push(resolve))
    return { code: 0, stdout: Buffer.from(JSON.stringify({ workflow_runs: [run] })), stderr: '' }
  }
  const options = { folder, demo: true, allowAssistant: false, delay: 1 }
  const center = new Center(new Workspace(lab.profile, { ...options, github: new GitHub(command) }))
  context.after(async () => {
    await center.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  center.add({ name: 'A', base: '' })
  const repository = { name: 'owner/tests', host: 'github', role: 'tests', folder: '' }
  await center.update(center.registry.connect('a', repository))
  const space = center.space('a')
  assert.equal(space?.snapshot.pipelines.length, 1)
  slow = true
  const reading = space?.sync()
  await center.registry.disconnect('a', 'owner/tests')
  slow = false
  const updated = center.update(center.registry.find('a') ?? assert.fail())
  assert.equal(space?.snapshot.pipelines.length, 0)
  for (const release of held) release()
  await Promise.all([reading, updated])
  assert.equal(space?.snapshot.pipelines.length, 0)
})
