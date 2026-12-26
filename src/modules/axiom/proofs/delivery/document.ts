/* One description of the report, written once and rendered as PDF and as a Word document. */

export type Tone = 'pass' | 'fail' | 'warn'

export interface Picture {
  body: Buffer
  mime: 'image/png' | 'image/jpeg'
  width: number
  height: number
}

export type Block =
  | { kind: 'heading'; level: 1 | 2; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'facts'; rows: [label: string, value: string][] }
  | { kind: 'list'; items: string[]; numbered: boolean }
  | { kind: 'notice'; tone: Tone; text: string }
  | { kind: 'picture'; picture: Picture; caption: string }
  /** The next block starts on another page. */
  | { kind: 'page' }

export interface ReportDocument {
  title: string
  subtitle: string
  created: string
  blocks: Block[]
}

/** Colours of the printed report, the same in both formats. */
export const ink: Readonly<Record<Tone, { text: string; surface: string }>> = {
  pass: { text: '117856', surface: 'E7F2EE' },
  fail: { text: 'BA3246', surface: 'F8EBED' },
  warn: { text: '986009', surface: 'F5EFE6' },
}

const pngMark = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
/** Frames that carry the size of a JPEG. */
const jpegFrames = new Set([0xc0, 0xc1, 0xc2])

function jpegSize(body: Buffer): [width: number, height: number] | undefined {
  let at = 2
  while (at + 9 < body.length && body[at] === 0xff) {
    if (jpegFrames.has(body[at + 1] ?? 0))
      return [body.readUInt16BE(at + 7), body.readUInt16BE(at + 5)]
    at += 2 + body.readUInt16BE(at + 2)
  }
  return undefined
}

/** Recognise a picture by its bytes. The declared type is never trusted. */
export function pictureOf(body: Buffer): Picture | undefined {
  if (body.length > 33 && body.subarray(0, 8).equals(pngMark))
    return { body, mime: 'image/png', width: body.readUInt32BE(16), height: body.readUInt32BE(20) }
  if (body[0] !== 0xff || body[1] !== 0xd8) return undefined
  const size = jpegSize(body)
  return size && { body, mime: 'image/jpeg', width: size[0], height: size[1] }
}
