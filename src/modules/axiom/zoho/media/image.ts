import { crc32 } from 'node:zlib'

import type { Limits, MediaImage, MediaRef } from './model.js'

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')
const maxSide = 16_384
const maxPixels = 50_000_000

const validSize = (width: number, height: number) =>
  width > 0 && height > 0 && width <= maxSide && height <= maxSide && width * height <= maxPixels

/** Read one PNG chunk, checking its length and checksum. */
function readChunk(body: Buffer, offset: number) {
  if (offset + 12 > body.length) return undefined
  const end = offset + 12 + body.readUInt32BE(offset)
  if (end > body.length) return undefined
  if (crc32(body.subarray(offset + 4, end - 4)) !== body.readUInt32BE(end - 4)) return undefined
  return { type: body.toString('latin1', offset + 4, offset + 8), end }
}

/** Walk every PNG chunk, from a sane header up to the final one. */
function validPng(body: Buffer) {
  const start = pngSignature.length
  const header = readChunk(body, start)
  if (!header || !validHeader(body, header.type, header.end - start)) return false
  let pixels = false
  let chunk = readChunk(body, header.end)
  while (chunk && chunk.type !== 'IEND') {
    if (chunk.type === 'IDAT') pixels = true
    chunk = readChunk(body, chunk.end)
  }
  return pixels && chunk?.end === body.length
}

const validHeader = (body: Buffer, type: string, length: number) =>
  type === 'IHDR' && length === 25 && validSize(body.readUInt32BE(16), body.readUInt32BE(20))

const frameMarker = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)

/** Read the JPEG segment at an offset, after any fill bytes. */
function readSegment(body: Buffer, start: number) {
  let offset = start
  while (body[offset] === 0xff && body[offset + 1] === 0xff) offset += 1
  if (offset + 9 > body.length || body[offset] !== 0xff) return undefined
  return { offset, marker: body.readUInt8(offset + 1), length: body.readUInt16BE(offset + 2) }
}

/** Walk the JPEG segments up to the scan, which must follow a frame and reach an end marker. */
function validJpeg(body: Buffer) {
  let framed = false
  let segment = readSegment(body, 2)
  while (segment && segment.marker !== 0xda) {
    const { offset, marker, length } = segment
    if (length < 2) return false
    if (frameMarker(marker)) {
      if (!validSize(body.readUInt16BE(offset + 7), body.readUInt16BE(offset + 5))) return false
      framed = true
    }
    segment = readSegment(body, offset + 2 + length)
  }
  if (!framed || !segment) return false
  return body.lastIndexOf('ffd9', undefined, 'hex') > segment.offset
}

/** Recognize a structurally complete PNG or JPEG from its bytes, never from a declared type. */
export function imageMime(body: Buffer): MediaImage['mime'] | undefined {
  if (body.subarray(0, 8).equals(pngSignature)) return validPng(body) ? 'image/png' : undefined
  if (body[0] === 0xff && body[1] === 0xd8) return validJpeg(body) ? 'image/jpeg' : undefined
  return undefined
}

/** Collect the requested images within the size limits, ignoring everything else. */
export class Basket {
  private readonly images = new Map<string, MediaImage>()
  private bytes = 0

  constructor(
    private readonly refs: readonly MediaRef[],
    private readonly limits: Limits,
  ) {}

  /** Identifiers of one kind that still have no accepted image. */
  missing(kind: MediaRef['kind']): Set<string> {
    const pending = this.refs.filter((ref) => ref.kind === kind && !this.images.has(ref.id))
    return new Set(pending.map((ref) => ref.id))
  }

  /** Whether a declared length may be downloaded. */
  fits(length: number): boolean {
    return length <= this.limits.imageBytes && this.bytes + length <= this.limits.totalBytes
  }

  /** Keep a valid image whose size matches the reference. */
  add(kind: MediaRef['kind'], id: string, body: Buffer): void {
    if (!this.missing(kind).has(id) || !this.fits(body.length)) return
    const sized = this.refs.filter((ref) => ref.id === id && ref.size !== undefined)
    if (sized.some((ref) => ref.size !== body.length)) return
    const mime = imageMime(body)
    if (!mime) return
    this.images.set(id, { id, mime, body })
    this.bytes += body.length
  }

  /** Accepted images in the order of the references, without repetition. */
  list(): MediaImage[] {
    const ids = new Set(this.refs.map((ref) => ref.id))
    return [...ids].flatMap((id) => this.images.get(id) ?? [])
  }
}
