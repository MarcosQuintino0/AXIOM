import { deflateSync, inflateSync } from 'node:zlib'

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
/** Maximum pixel count accepted by the screenshot decoder. */
export const maxScreenshotPixels = 4_194_304

function paeth(left: number, above: number, corner: number) {
  const estimate = left + above - corner
  const distanceLeft = Math.abs(estimate - left)
  const distanceAbove = Math.abs(estimate - above)
  const distanceCorner = Math.abs(estimate - corner)
  return distanceLeft <= distanceAbove && distanceLeft <= distanceCorner
    ? left
    : distanceAbove <= distanceCorner
      ? above
      : corner
}

/** Pixel data decoded from a Chromium screenshot. */
export interface Screenshot {
  width: number
  height: number
  channels: 3 | 4
  pixels: Buffer
}

function screenshotHeader(bytes: Buffer): Omit<Screenshot, 'pixels'> {
  if (
    !bytes.subarray(0, 8).equals(signature) ||
    bytes.length < 45 ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw Error('Captura PNG inválida')

  return imageLayout(bytes)
}

function imageLayout(bytes: Buffer): Omit<Screenshot, 'pixels'> {
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  const colorType = bytes.readUInt8(25)
  const channels = colorType === 2 ? 3 : colorType === 6 ? 4 : undefined
  if (
    !width ||
    !height ||
    width * height > maxScreenshotPixels ||
    bytes[24] !== 8 ||
    !channels ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]
  )
    throw Error('Formato ou tamanho de captura fora do limite')

  return { width, height, channels }
}

function imageChunks(bytes: Buffer) {
  const chunks = []
  let ended = false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset)
    const end = offset + 12 + length
    if (end > bytes.length) throw Error('Captura PNG incompleta')
    const name = bytes.toString('ascii', offset + 4, offset + 8)
    if (name === 'IDAT') chunks.push(bytes.subarray(offset + 8, end - 4))
    if (name === 'IEND') {
      ended = length === 0 && end === bytes.length
      break
    }
    offset = end
  }
  if (!ended || !chunks.length) throw Error('Captura PNG incompleta')
  return Buffer.concat(chunks)
}

// PNG predictors reference already reconstructed bytes on this row or the previous row.
function prediction(filter: number, left: number, above: number, corner: number): number {
  switch (filter) {
    case 0:
      return 0
    case 1:
      return left
    case 2:
      return above
    case 3:
      return (left + above) >> 1
    default:
      return paeth(left, above, corner)
  }
}

interface ScanlineLayout {
  stride: number
  channels: number
}

function reconstructRow(
  raw: Buffer,
  pixels: Buffer,
  rowIndex: number,
  { stride, channels }: ScanlineLayout,
) {
  const row = rowIndex * stride
  const start = rowIndex * (stride + 1)
  const filter = raw.readUInt8(start)
  if (filter > 4) throw Error('Filtro da captura PNG inválido')
  for (let x = 0; x < stride; x++) {
    const i = row + x
    const left = x >= channels ? pixels.readUInt8(i - channels) : 0
    const above = rowIndex ? pixels.readUInt8(i - stride) : 0
    const corner = rowIndex && x >= channels ? pixels.readUInt8(i - stride - channels) : 0
    const offset = prediction(filter, left, above, corner)
    pixels[i] = raw.readUInt8(start + x + 1) + offset
  }
}

function reconstruct(raw: Buffer, height: number, layout: ScanlineLayout) {
  const pixels = Buffer.allocUnsafe(height * layout.stride)
  for (let y = 0; y < height; y++) reconstructRow(raw, pixels, y, layout)
  return pixels
}

/** Decode a non-interlaced, 8-bit RGB or RGBA PNG from Chromium. */
export function decodeScreenshot(bytes: Buffer): Screenshot {
  const { width, height, channels } = screenshotHeader(bytes)
  const compressed = imageChunks(bytes)
  const stride = width * channels
  const size = height * (stride + 1)
  const raw = inflateSync(compressed, { maxOutputLength: size })
  if (raw.length !== size) throw Error('Linhas da captura PNG incompletas')
  return { width, height, channels, pixels: reconstruct(raw, height, { stride, channels }) }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})

function pngChunk(name: string, payload: Buffer) {
  const chunk = Buffer.allocUnsafe(payload.length + 12)
  chunk.writeUInt32BE(payload.length)
  chunk.write(name, 4, 4, 'ascii')
  payload.copy(chunk, 8)
  let crc = 0xffffffff
  for (let i = 4; i < chunk.length - 4; i++) {
    const tableIndex = (crc ^ chunk.readUInt8(i)) & 255
    crc = (crc >>> 8) ^ (crcTable[tableIndex] ?? 0)
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, chunk.length - 4)
  return chunk
}

/** Encode RGB rows, each prefixed by a zero filter byte, into an overlay PNG. */
export function encodeDiff(width: number, height: number, scanlines: Buffer) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}
