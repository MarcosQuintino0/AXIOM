import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { Refusal } from '../missions/model.js'
import { readSettings, type StoredProof } from './decode.js'
import {
  type OpenedMedia,
  type Proof,
  type ProofArea,
  type ProofMedia,
  type ProofRun,
  type ProofSettings,
  type ProofUsage,
  settingLimits,
} from './model.js'
import { protect } from './protect.js'
import { VaultDocuments } from './vault-documents.js'
import { isId, newId, VaultFiles } from './vault-files.js'
import { type ProofRow, VaultStore } from './vault-store.js'

const DAY = 24 * 60 * 60 * 1000
const MEGABYTE = 1024 * 1024

export interface VaultOptions {
  /** Folder of the product. The vault creates its own folder inside. */
  folder: string
  product: string
  clock: () => number
  /**
   * Digest of the evidence that the mission recorded for an execution. Undefined without a
   * result, and empty when the recorded evidence was changed.
   */
  recorded: (run: ProofRun) => string | undefined
}

/** An execution ready to be kept. Media come in order of importance. */
export interface ProofDraft {
  proof: Omit<StoredProof, 'id' | 'media'>
  media: { info: Omit<StoredProof['media'][number], 'id'>; body: Buffer }[]
}

const reasons = {
  missing: 'Esta mídia não existe nesta tentativa.',
  expired: 'O prazo de guarda desta mídia terminou.',
  removed: 'Esta mídia foi apagada por uma pessoa.',
  damaged: 'O arquivo mudou ou sumiu depois da gravação, por isso não é mostrado.',
}
const refused = (state: keyof typeof reasons): OpenedMedia => ({ state, reason: reasons[state] })
const changedRecord: OpenedMedia = {
  state: 'damaged',
  reason: 'O registro deste teste mudou depois de gravado, por isso a mídia não é mostrada.',
}

const salesOf = (proof: StoredProof) =>
  new Set(proof.steps.flatMap((step) => step.after.map((sale) => sale.id)))

/** The first failure of the same case, when this one failed again with other sales. */
function reproducedBy(proof: StoredProof, earlier: StoredProof[]): string {
  if (proof.state !== 'complete' || proof.status !== 'failed') return ''
  const used = salesOf(proof)
  const original = earlier.find((other) => {
    const sales = salesOf(other)
    const same = other.caseId === proof.caseId && other.state === 'complete'
    return (
      same && other.status === 'failed' && sales.size > 0 && ![...sales].some((id) => used.has(id))
    )
  })
  return used.size > 0 && original ? original.id : ''
}

function checkRange(value: number, [min, max]: readonly [number, number], name: string): void {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Refusal(`${name}: informe um número inteiro de ${min} a ${max}.`)
}

/**
 * Evidence of one product. Metadata stays after the media expires, so that an absence is always
 * explained. Bytes are only read by an ID created here, and their SHA-256 is checked each time.
 */
export class ProofVault {
  readonly folder: string
  private readonly store: VaultStore
  private readonly files: VaultFiles
  private readonly documents: VaultDocuments
  private readonly clock: () => number
  private readonly recorded: VaultOptions['recorded']

  constructor(options: VaultOptions) {
    this.folder = join(options.folder, 'proofs')
    this.clock = options.clock
    this.recorded = options.recorded
    this.store = new VaultStore(this.folder, options.product)
    try {
      this.files = new VaultFiles(this.folder)
      this.files.clean(new Set(this.store.files().map((file) => file.id)))
      this.sweep()
      this.documents = new VaultDocuments(this.folder)
    } catch (error) {
      this.store.close()
      throw error
    }
  }

  settings(): ProofSettings {
    return readSettings(this.store.settings())
  }

  /** Change the preferences. A shorter retention applies at once to what is already kept. */
  configure(input: ProofSettings): ProofSettings {
    checkRange(input.retentionDays, settingLimits.retentionDays, 'Dias de guarda')
    checkRange(input.limitMegabytes, settingLimits.limitMegabytes, 'Limite em MB')
    // Reading it back drops anything that is not a preference.
    const settings = readSettings(JSON.stringify(input))
    this.sweep()
    this.store.saveSettings(JSON.stringify(settings))
    this.sweep()
    return settings
  }

  usage(): ProofUsage {
    this.sweep()
    const files = this.store.files()
    return {
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
      limitBytes: this.settings().limitMegabytes * MEGABYTE,
      files: files.length,
    }
  }

  /**
   * Proofs of an attempt, oldest first. A complete proof appears only when the mission recorded
   * a result with exactly the same evidence.
   */
  of(attempt: string): Proof[] {
    this.sweep()
    const rows = this.store.of(attempt).flatMap((row) => {
      const { proof } = row
      return proof && this.supports(proof) ? [{ row, proof }] : []
    })
    const proofs = rows.map((entry) => entry.proof)
    return rows.map(({ row, proof }, index) => this.view(row, proof, proofs.slice(0, index)))
  }

  find(attempt: string, id: string): Proof | undefined {
    return this.of(attempt).find((proof) => proof.id === id)
  }

  /** Cases whose proof or result was changed after it was written. It supports nothing. */
  damaged(attempt: string): string[] {
    const rows = this.store.of(attempt).filter((row) => this.changed(row))
    return [...new Set(rows.map((row) => row.caseId))]
  }

  /**
   * Cases with a complete proof whose result does not exist. While an attempt runs, the result
   * may still be on its way. After it ended, the result was lost.
   */
  orphans(attempt: string): string[] {
    const rows = this.store.of(attempt).filter(({ proof }) => {
      return proof?.state === 'complete' && this.recorded(proof) === undefined
    })
    return [...new Set(rows.map((row) => row.caseId))]
  }

  /** Read a media file of an attempt, or tell why it cannot be shown. */
  open(attempt: string, id: string): OpenedMedia {
    if (!isId(id)) return refused('missing')
    this.sweep()
    const owner = this.store.media(id)
    if (owner?.attempt !== attempt) return refused('missing')
    if (owner.state !== 'available') return refused(owner.state)
    const media = this.find(attempt, owner.proof)?.media.find((item) => item.id === id)
    if (!media) {
      const row = this.store.of(attempt).find((entry) => entry.id === owner.proof)
      return row && this.changed(row) ? changedRecord : refused('missing')
    }
    const body = this.files.read(id, media.bytes, media.sha256)
    if (body) return { state: 'available', media, body }
    this.store.mark(id, 'damaged')
    return refused('damaged')
  }

  /** Write something about a proof, without changing it. */
  annotate(attempt: string, id: string, text: string): Proof {
    const note = protect(text.trim())
    if (note.length === 0 || note.length > 500)
      throw new Refusal('A anotação precisa ter de 1 a 500 caracteres.')
    if (!this.find(attempt, id)) throw new Refusal('Não encontrei essa prova.')
    this.store.addNote(id, { time: new Date(this.clock()).toISOString(), text: note })
    const proof = this.find(attempt, id)
    if (!proof) throw new Refusal('Não encontrei essa prova.')
    return proof
  }

  /**
   * Delete the video and images of an attempt, at the request of a person. The technical record
   * of the steps is data of the test and stays. Returns the freed bytes.
   */
  discard(attempt: string): number {
    const files = this.store.pictures({ attempt })
    for (const { id } of files) this.erase(id, 'removed')
    return files.reduce((sum, file) => sum + file.bytes, 0)
  }

  /** Whether this execution already has a complete proof, from before a restart. */
  has(run: ProofRun): boolean {
    return this.store.completeOf(run) !== undefined
  }

  /** Private folder for one capture. `unstage` deletes it. */
  stage(): string {
    return this.files.stage()
  }
  unstage(folder: string): void {
    this.files.unstage(folder)
  }

  /**
   * Keep an execution. The same evidence of the same execution is kept once. Media that do not
   * fit in the limit are left out, with the reason, and never push out older ones.
   */
  save({ proof, media }: ProofDraft): void {
    this.sweep()
    const known = proof.state === 'complete' ? this.store.completeOf(proof) : undefined
    if (known !== undefined) {
      const row = this.store.of(proof.attempt).find((entry) => entry.id === known)
      if (row?.proof?.evidenceDigest === proof.evidenceDigest) return
      for (const file of this.store.filesOf(known)) this.files.delete(file.id)
      this.store.drop(known)
    }
    const { bytes, limitBytes } = this.usage()
    let free = limitBytes - bytes
    const kept = media.flatMap(({ info, body }) => {
      if (body.length > free) return []
      free -= body.length
      return [{ info: { ...info, id: newId() }, body }]
    })
    const left = media.length - kept.length
    const gap = `O limite de espaço das provas foi atingido. Arquivos não guardados: ${left}.`
    this.write({ ...proof, gaps: left > 0 ? [...proof.gaps, gap] : proof.gaps }, kept)
  }

  /** Keep a text derived from the proofs, up to 2 MB. The same key is replaced. */
  keep(area: ProofArea, key: string, body: string): void {
    this.documents.keep(area, key, body)
  }
  /** Read a kept text. One that was changed outside of the vault is refused. */
  recall(area: ProofArea, key: string): string | undefined {
    return this.documents.recall(area, key)
  }
  keys(area: ProofArea): string[] {
    return this.documents.keys(area)
  }
  /** Private folder for the temporary files of an area. */
  area(area: ProofArea): string {
    const folder = join(this.folder, 'areas', area)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    return folder
  }

  close(): void {
    this.documents.close()
    this.store.close()
  }

  private write(
    proof: ProofDraft['proof'],
    kept: { info: StoredProof['media'][number]; body: Buffer }[],
  ): void {
    try {
      for (const { info, body } of kept) this.files.write(info.id, body)
      const media = kept.map((entry) => entry.info)
      this.store.add({ ...proof, id: newId(), media }, this.clock())
    } catch (error) {
      for (const { info } of kept) this.files.delete(info.id)
      throw error
    }
  }

  private supports(proof: StoredProof): boolean {
    return proof.state === 'interrupted' || this.recorded(proof) === proof.evidenceDigest
  }

  /** An execution without a result was never recorded, which is different from changed. */
  private changed({ proof }: ProofRow): boolean {
    if (!proof) return true
    if (proof.state === 'interrupted') return false
    const digest = this.recorded(proof)
    return digest !== undefined && digest !== proof.evidenceDigest
  }

  private view(row: ProofRow, proof: StoredProof, earlier: StoredProof[]): Proof {
    return {
      ...proof,
      media: proof.media.map((info): ProofMedia => {
        const state = this.store.media(info.id)?.state ?? 'damaged'
        const gone = state === 'available' && !this.files.has(info.id)
        return { ...info, state: gone ? 'damaged' : state }
      }),
      expires: new Date(row.created + this.settings().retentionDays * DAY).toISOString(),
      reproduces: reproducedBy(proof, earlier),
      notes: this.store.notes(proof.id),
    }
  }

  private erase(id: string, state: 'expired' | 'removed'): void {
    this.files.delete(id)
    this.store.mark(id, state)
  }

  /** Delete the video and images whose retention ended. The data of the test stays. */
  private sweep(): void {
    const until = this.clock() - this.settings().retentionDays * DAY
    for (const { id } of this.store.pictures({ until })) this.erase(id, 'expired')
  }
}
