import { crc32, deflateSync, inflateSync } from 'node:zlib'

/** Pixels of a picture, three bytes each. */
export interface Bitmap {
  width: number
  height: number
  rgb: Buffer
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function chunks(png: Buffer) {
  const found = new Map<string, Buffer[]>()
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at)
    const type = png.toString('latin1', at + 4, at + 8)
    found.set(type, [...(found.get(type) ?? []), png.subarray(at + 8, at + 8 + size)])
    at += size + 12
  }
  return found
}

function paeth(left: number, up: number, corner: number): number {
  const estimate = left + up - corner
  const toLeft = Math.abs(estimate - left)
  const toUp = Math.abs(estimate - up)
  const toCorner = Math.abs(estimate - corner)
  if (toLeft <= toUp && toLeft <= toCorner) return left
  return toUp <= toCorner ? up : corner
}

function predicted(filter: number, left: number, up: number, corner: number): number {
  if (filter === 1) return left
  if (filter === 2) return up
  if (filter === 3) return (left + up) >> 1
  return filter === 4 ? paeth(left, up, corner) : 0
}

/** Undo the filter of one row; `source` is its filter byte followed by the filtered bytes. */
function unfilterRow(
  out: Buffer,
  source: Buffer,
  { start, stride, step }: { start: number; stride: number; step: number },
): void {
  const filter = source[0]!
  for (let x = 0; x < stride; x++) {
    const at = start + x
    const left = x >= step ? out[at - step]! : 0
    const up = start ? out[at - stride]! : 0
    const corner = start && x >= step ? out[at - stride - step]! : 0
    out[at] = source[1 + x]! + predicted(filter, left, up, corner)
  }
}

function unfilter(raw: Buffer, stride: number, height: number, step: number): Buffer {
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++)
    unfilterRow(out, raw.subarray(y * (stride + 1)), { start: y * stride, stride, step })
  return out
}

/** Read the 8 bit RGB or RGBA pictures a browser writes. */
export function decodePng(png: Buffer): Bitmap {
  const found = chunks(png)
  const header = found.get('IHDR')![0]!
  const width = header.readUInt32BE(0)
  const height = header.readUInt32BE(4)
  const [depth, color, , , interlace] = header.subarray(8)
  if (depth !== 8 || (color !== 2 && color !== 6) || interlace)
    throw new Error('Formato de imagem não suportado na comparação')
  const step = color === 6 ? 4 : 3
  const data = unfilter(inflateSync(Buffer.concat(found.get('IDAT')!)), width * step, height, step)
  if (step === 3) return { width, height, rgb: data }
  const rgb = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i++) data.copy(rgb, i * 3, i * 4, i * 4 + 3)
  return { width, height, rgb }
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const frame = Buffer.alloc(8)
  frame.writeUInt32BE(data.length, 0)
  frame.writeUInt32BE(crc32(body), 4)
  return Buffer.concat([frame.subarray(0, 4), body, frame.subarray(4)])
}

/** Write a picture as PNG. */
export function encodePng({ width, height, rgb }: Bitmap): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++)
    rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
