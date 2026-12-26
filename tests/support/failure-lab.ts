import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import type { Agent } from '../../src/modules/axiom/claude-agent.js'
import { type FailureLabOptions, openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'

/** The synthetic pages are static, so an absent field does not need the usual wait. */
export const shortPatience = 400

/** Scripted agent of the tests. No real client is ever called with it. */
export function scripted(diagnosis: object, more: string[] = []) {
  const contexts: string[] = []
  const agent: Agent = ({ context }) => {
    contexts.push(context)
    const checks = ['repeat', ...more]
    const cases = checks.map((check) => ({ title: check, reason: 'x', expected: 'y', check }))
    const answer =
      contexts.length === 1 ? { understanding: 'a', hypothesis: 'b', cases } : diagnosis
    return Promise.resolve({
      answer,
      text: JSON.stringify(answer),
      remark: '',
      model: 'scripted',
      session: 's',
      durationMs: 1,
      costUsd: undefined,
    })
  }
  return { agent, contexts }
}

/** Second answer of the scripted agent. `to` proposes another field for the balance test. */
export const diagnosis = (cause: string, to?: string) => ({
  cause,
  explanation: 'x',
  evidence: ['e'],
  gaps: [],
  change: to ? { step: 'conferir', from: 'saldo-venda', to } : null,
})

/** Failure laboratory in a temporary folder, closed and removed after the test. */
export function openLab(t: TestContext, options: Partial<FailureLabOptions> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-failure-lab-'))
  const usual = { folder, allowAssistant: true, patience: shortPatience }
  const lab = openFailureLab({ ...usual, ...options })
  t.after(async () => {
    await lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return { lab, folder }
}
