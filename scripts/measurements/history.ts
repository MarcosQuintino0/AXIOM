import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { count } from './budget.js'
import { campaignRecord, summarizeCampaign } from './campaign.js'

type Summary = ReturnType<typeof summarizeCampaign>
type Agent = Summary['agents'][number] & { currency: string }

/** Read external data as unknown, leaving shape checks to each contract. */
export function readData(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function filename(id: string) {
  return digest(id) + '.json'
}

/** Record only normalized counters and identifiers. Reject duplicate campaign identifiers. */
export function saveCampaign(directory: string, budget: unknown, result: unknown) {
  const normalized = campaignRecord(budget, result)
  const report = summarizeCampaign(normalized.plan, normalized.result)
  const file = join(directory, filename(report.id))
  mkdirSync(directory, { recursive: true })
  writeFileSync(file, JSON.stringify(normalized, null, 2) + '\n', { flag: 'wx' })
  return report
}

function readCampaign(directory: string, name: string) {
  const entry = readData(join(directory, name))
  check(isRecord(entry), 'Expected a campaign history entry.')
  const summary = summarizeCampaign(entry.plan, entry.result)
  check(name === filename(summary.id), 'History identity mismatch.')
  return summary
}

function sum(values: (number | null)[], integer = false) {
  let total = 0
  for (const value of values) {
    if (value === null) return null
    total += value
  }
  return integer ? count(total, 'history') : Number(total.toFixed(12))
}

function agentSummary(rows: Agent[]) {
  const first = rows[0]
  check(first, 'Expected at least one agent record.')
  return {
    agent: first.agent,
    model: first.model,
    currency: first.currency,
    campaigns: rows.length,
    input: sum(
      rows.map((row) => row.input),
      true,
    ),
    output: sum(
      rows.map((row) => row.output),
      true,
    ),
    cached: sum(
      rows.map((row) => row.cached),
      true,
    ),
    tokens: sum(
      rows.map((row) => row.tokens),
      true,
    ),
    amount: sum(rows.map((row) => row.amount)),
    unpriced: rows.filter((row) => row.amount === null).length,
  }
}

/** Revalidate entries on read and keep prices in separate model and currency groups. */
export function campaignHistory(directory: string) {
  const files = existsSync(directory)
    ? readdirSync(directory).filter((file) => file.endsWith('.json'))
    : []
  const campaigns = files.map((name) => readCampaign(directory, name))
  campaigns.sort(
    (left, right) =>
      Number(left.startedAt === null) - Number(right.startedAt === null) ||
      (left.startedAt ?? '').localeCompare(right.startedAt ?? '') ||
      left.id.localeCompare(right.id),
  )
  const groups = new Map<string, Agent[]>()
  for (const { agents, currency } of campaigns) {
    for (const agent of agents) {
      const key = JSON.stringify([agent.agent, agent.model, currency])
      const group = groups.get(key) ?? []
      group.push({ ...agent, currency })
      groups.set(key, group)
    }
  }
  return { campaigns, byAgent: Array.from(groups.values(), agentSummary) }
}
