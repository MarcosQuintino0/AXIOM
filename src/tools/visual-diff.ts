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

/** A rectangular area measured in screenshot pixels. */
export interface ScreenshotRegion {
  x: number
  y: number
  width: number
  height: number
}

interface DiffOptions {
  channelTolerance?: number | undefined
  region?: ScreenshotRegion | undefined
  details?: boolean | undefined
  image?: boolean | undefined
}

interface DiffMetrics {
  area: ScreenshotRegion
  changedPixels: number
  pixelRatio: number
  meanAbsoluteChannelDelta: number
  bounds?: ScreenshotRegion | null
  regions?: (ScreenshotRegion & { changedPixels: number; pixelRatio: number })[]
}

/** Decodes a non-interlaced, 8-bit RGB or RGBA PNG from Chromium. */
export function decodeScreenshot(bytes: Buffer): Screenshot {
  if (
    !bytes.subarray(0, 8).equals(signature) ||
    bytes.length < 45 ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw Error('Captura PNG inválida')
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
  const stride = width * channels
  const size = height * (stride + 1)
  const raw = inflateSync(Buffer.concat(chunks), { maxOutputLength: size })
  if (raw.length !== size) throw Error('Linhas da captura PNG incompletas')
  const pixels = Buffer.allocUnsafe(height * stride)
  for (let y = 0; y < height; y++) {
    const row = y * stride
    const start = y * (stride + 1)
    const filter = raw.readUInt8(start)
    if (filter > 4) throw Error('Filtro da captura PNG inválido')
    for (let x = 0; x < stride; x++) {
      const i = row + x
      const left = x >= channels ? pixels.readUInt8(i - channels) : 0
      const above = y ? pixels.readUInt8(i - stride) : 0
      const corner = y && x >= channels ? pixels.readUInt8(i - stride - channels) : 0
      const offset =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? above
              : filter === 3
                ? (left + above) >> 1
                : paeth(left, above, corner)
      pixels[i] = raw.readUInt8(start + x + 1) + offset
    }
  }
  return { width, height, channels, pixels }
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

function encodeDiff(width: number, height: number, scanlines: Buffer) {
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

function writeDiffPixel(
  scanlines: Buffer,
  pos: number,
  second: Screenshot,
  secondOffset: number,
  different: boolean,
): void {
  const gray = Math.round(
    (second.pixels.readUInt8(secondOffset) +
      second.pixels.readUInt8(secondOffset + 1) +
      second.pixels.readUInt8(secondOffset + 2)) /
      12 +
      160,
  )
  scanlines[pos] = different ? 209 : gray
  scanlines[pos + 1] = different ? 13 : gray
  scanlines[pos + 2] = different ? 91 : gray
}

/** Compares screenshot pixels and optionally builds a PNG with highlighted changes. */
export function pixelDiff(
  first: Screenshot,
  second: Screenshot,
  { channelTolerance = 0, region, details = false, image = false }: DiffOptions = {},
) {
  if (first.width !== second.width || first.height !== second.height)
    throw Error('Capturas com dimensões diferentes')
  const { x, y, width, height } = region ?? { x: 0, y: 0, width: first.width, height: first.height }
  if (x + width > first.width || y + height > first.height) throw Error('Região fora da captura')

  const tileSize = 64
  const tileColumns = Math.ceil(width / tileSize)
  const tiles = details ? new Uint32Array(tileColumns * Math.ceil(height / tileSize)) : undefined
  const diffStride = width * 3 + 1
  const scanlines = image ? Buffer.alloc(diffStride * height) : undefined
  let left = width,
    top = height,
    right = -1,
    bottom = -1,
    changedPixels = 0,
    sumDelta = 0
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const pixelIndex = (y + row) * first.width + x + col
      const firstOffset = pixelIndex * first.channels
      const secondOffset = pixelIndex * second.channels
      const redDelta = Math.abs(
        first.pixels.readUInt8(firstOffset) - second.pixels.readUInt8(secondOffset),
      )
      const greenDelta = Math.abs(
        first.pixels.readUInt8(firstOffset + 1) - second.pixels.readUInt8(secondOffset + 1),
      )
      const blueDelta = Math.abs(
        first.pixels.readUInt8(firstOffset + 2) - second.pixels.readUInt8(secondOffset + 2),
      )
      const alpha = Math.abs(
        (first.channels === 4 ? first.pixels.readUInt8(firstOffset + 3) : 255) -
          (second.channels === 4 ? second.pixels.readUInt8(secondOffset + 3) : 255),
      )
      const different = Math.max(redDelta, greenDelta, blueDelta, alpha) > channelTolerance
      sumDelta += redDelta + greenDelta + blueDelta + alpha
      if (different) {
        changedPixels++
        if (tiles) {
          const tile = Math.floor(row / tileSize) * tileColumns + Math.floor(col / tileSize)
          tiles[tile] = (tiles[tile] ?? 0) + 1
          left = Math.min(left, col)
          right = Math.max(right, col)
          top = Math.min(top, row)
          bottom = Math.max(bottom, row)
        }
      }
      if (scanlines) {
        writeDiffPixel(scanlines, row * diffStride + 1 + col * 3, second, secondOffset, different)
      }
    }
  }
  const metrics: DiffMetrics = {
    area: { x, y, width, height },
    changedPixels,
    pixelRatio: changedPixels / (width * height),
    meanAbsoluteChannelDelta: sumDelta / (width * height * 4),
  }
  if (tiles) {
    metrics.bounds = changedPixels
      ? { x: x + left, y: y + top, width: right - left + 1, height: bottom - top + 1 }
      : null
    metrics.regions = [...tiles.entries()]
      .filter(([, count]) => count)
      .map(([tile, count]) => {
        const dx = (tile % tileColumns) * tileSize
        const dy = Math.floor(tile / tileColumns) * tileSize
        const tileWidth = Math.min(tileSize, width - dx)
        const tileHeight = Math.min(tileSize, height - dy)
        return {
          x: x + dx,
          y: y + dy,
          width: tileWidth,
          height: tileHeight,
          changedPixels: count,
          pixelRatio: count / (tileWidth * tileHeight),
        }
      })
      .sort((a, b) => b.changedPixels - a.changedPixels)
      .slice(0, 12)
  }
  return {
    metrics,
    png: scanlines && changedPixels ? encodeDiff(width, height, scanlines) : undefined,
  }
}
