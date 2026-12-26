import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import { catalog } from '../../src/modules/axiom/missions/catalog.js'
import { openDestination } from '../../src/modules/axiom/missions/destination.js'
import { Missions } from '../../src/modules/axiom/missions/engine.js'
import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { LabOperation, Laboratory, Team } from '../../src/modules/axiom/missions/model.js'
import { teamOf } from '../../src/modules/axiom/missions/team.js'
import type { Proof } from '../../src/modules/axiom/proofs/model.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'

/** The real laboratory, counting each operation that reaches it. */
function countedLab(folder: string) {
  const lab = openLaboratory(folder, { latency: 5 })
  const sent: LabOperation[] = []
  const first = Promise.withResolvers<void>()
  const counted: Laboratory = {
    installation: (base) => lab.installation(base),
    install: (base, version) => lab.install(base, version),
    reader: (base) => lab.reader(base),
    find: (base, key) => lab.find(base, key),
    close: () => lab.close(),
    execute(base, operation) {
      sent.push(operation)
      first.resolve()
      return lab.execute(base, operation)
    },
  }
  return { lab: counted, sent, started: first.promise }
}

/** The missions of Mercado Demo with its real laboratory and a vault. */
export function openProofs(t: TestContext, capture?: BeginCapture) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-proofs-'))
  const opened: Missions[] = []
  const start = () => {
    const { lab, sent, started } = countedLab(folder)
    const desk = new Missions({
      ...{ folder, catalog, laboratory: lab, destination: openDestination(folder) },
      ...{ allowAssistant: false, delay: 0 },
      proofs: { product: 'mercado-demo', capture },
    })
    opened.push(desk)
    return { desk, lab, sent, started }
  }
  t.after(async () => {
    for (const desk of opened) await desk.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  return { folder, start, ...start() }
}

/** Receive the whole batch and investigate one ticket, answering its question. */
export function investigate(desk: Missions, number: string, team: Team = teamOf('light')) {
  desk.receive('batch')
  return desk.start(`${number}-1`, 1, team)
}

/** Investigate again a ticket that already ended once, in the same base. */
export const investigateAgain = (desk: Missions, number: string): string =>
  desk.start(`${number}-1`, 2, teamOf('light'))

/** Complete proofs of one case, oldest first. */
export const completeOf = (desk: Missions, attempt: string, caseId: string): Proof[] =>
  (desk.proofs?.of(attempt) ?? []).filter(
    (proof) => proof.state === 'complete' && proof.caseId === caseId,
  )
