import { Refusal } from '../../missions/model.js'
import { type Attachment, Unavailable } from './attachments.js'
import type { Vault } from './material.js'

const megabyte = 1024 * 1024
/** Everything of one export stays in memory until it is answered. */
const maxExport = 200 * megabyte

/** Reads the selected files once. The report and the package share the same bytes. */
export class ContentReader {
  private readonly known = new Map<string, Buffer>()

  constructor(
    private readonly vault: Vault,
    selected: Attachment[],
  ) {
    const bytes = selected.reduce((sum, item) => sum + item.bytes, 0)
    if (bytes > maxExport)
      throw new Refusal(
        `Os anexos somam ${Math.ceil(bytes / megabyte)} MB e o limite é ${maxExport / megabyte} MB. Desmarque alguns vídeos.`,
      )
  }

  /** A file that expired or changed since the preview stops the export. */
  read(item: Attachment): Buffer {
    const kept = this.known.get(item.id)
    if (kept) return kept
    try {
      const body = item.read(this.vault)
      this.known.set(item.id, body)
      return body
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error
      throw new Refusal(`${item.label}: ${error.message} Revise os anexos.`)
    }
  }
}
