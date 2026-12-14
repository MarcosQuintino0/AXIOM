import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { checkOutput } from '../../src/core/persistence/artifacts.js'
import { policy } from '../../src/core/policy.js'
import { loadMission } from '../../src/core/session/mission.js'
import { arrayOf, isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'

/** Read a named file within one QA directory, without resolving HTML links or accepting subpaths. */
export function bytes(directory: string, file: string) {
  check(
    /^[\p{L}\p{N}][\p{L}\p{N}._ -]*\.(?:html|json|txt)$/u.test(file),
    'Expected a local file name',
  )
  checkOutput(directory, true)
  const path = join(directory, file)
  const entry = lstatSync(path)
  check(entry.isFile() && entry.nlink === 1 && entry.size <= 16 * 1024 * 1024, 'Invalid study file')
  return readFileSync(path)
}

/** Decode local study files as UTF-8 including browser downloads with a BOM. */
export function decode(content: Buffer) {
  return new TextDecoder('utf8', { fatal: true }).decode(content)
}

/** Read a JSON object only. Callers validate its fields before use. */
export function object(directory: string, file: string) {
  check(file.endsWith('.json'), 'Expected JSON input')
  return parseObject(bytes(directory, file))
}

/** Parse exactly the bytes whose digest was verified. */
export function parseObject(content: Buffer) {
  const value: unknown = JSON.parse(decode(content))
  check(isRecord(value), 'Expected an object')
  return value
}

/** Require a bounded, explicit observation rather than an inferred default. */
export function text(value: unknown): string {
  check(typeof value === 'string' && value.trim() && value.length <= 4000, 'Invalid study text')
  return value.trim()
}

function session(root: string) {
  checkOutput(root, true)
  const qa = join(root, '.qa')
  checkOutput(qa, true)
  check(object(root, 'mission.json').synthetic !== false, 'Non-synthetic mission')
  const { mission, hash } = loadMission(join(root, 'mission.json'))
  policy(mission)
  const state = object(qa, 'state.json')
  const rawReport = bytes(qa, 'report.json')
  const reportHash = digest(rawReport)
  check(state.missionHash === hash && state.reportHash === reportHash, 'Changed mission or report')
  const report = parseObject(rawReport)
  check(
    report.id === state.id &&
      report.closed === state.closed &&
      typeof state.closed === 'string' &&
      report.environment === 'lab' &&
      arrayOf(report.findings, isRecord),
    'Expected a closed laboratory report',
  )
  return {
    qa,
    session: text(report.id),
    version: text(report.version),
    reportHash,
    findings: report.findings,
  }
}

/** Bind a selected guide to its closed QA session and the operator's prior digest. */
export function source(root: string, finding: string, guideHash: string) {
  check(/^F[1-9]\d*$/.test(finding), 'Expected a finding ID')
  const { qa, findings, ...metadata } = session(root)
  const row = findings.find((item) => item.id === finding)
  check(row && isRecord(row.guide), 'Missing guide in report')
  const html = bytes(qa, finding + '.html')
  const content = decode(html)
  check(
    digest(html) === guideHash &&
      content.includes('data-finding="' + finding + '"') &&
      content.includes(metadata.session + ' · ' + text(row.run)),
    'Guide does not match reference',
  )
  return {
    html,
    metadata: {
      ...metadata,
      finding,
      guideHash,
      run: text(row.run),
      expected: text(row.expected),
      observed: text(row.observed),
    },
  }
}
