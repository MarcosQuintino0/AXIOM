import { encodeDiff, type Screenshot } from './screenshot-png.js'

export { decodeScreenshot, maxScreenshotPixels, type Screenshot } from './screenshot-png.js'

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

interface DiffOverlay {
  scanlines: Buffer
  second: Screenshot
}

function writeDiffPixel(
  { scanlines, second }: DiffOverlay,
  pos: number,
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

const tileSize = 64

interface Heatmap {
  columns: number
  counts: Uint32Array
  left: number
  right: number
  top: number
  bottom: number
}

function createHeatmap({ width, height }: ScreenshotRegion): Heatmap {
  const columns = Math.ceil(width / tileSize)
  return {
    columns,
    counts: new Uint32Array(columns * Math.ceil(height / tileSize)),
    left: width,
    top: height,
    right: -1,
    bottom: -1,
  }
}

function markChange(map: Heatmap | undefined, col: number, row: number) {
  if (!map) return
  const tile = Math.floor(row / tileSize) * map.columns + Math.floor(col / tileSize)
  map.counts[tile] = (map.counts[tile] ?? 0) + 1
  map.left = Math.min(map.left, col)
  map.right = Math.max(map.right, col)
  map.top = Math.min(map.top, row)
  map.bottom = Math.max(map.bottom, row)
}

function changedRegions(map: Heatmap, { x, y, width, height }: ScreenshotRegion) {
  return [...map.counts.entries()]
    .filter(([, count]) => count)
    .map(([tile, count]) => {
      const dx = (tile % map.columns) * tileSize
      const dy = Math.floor(tile / map.columns) * tileSize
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
    .sort((first, second) => second.changedPixels - first.changedPixels)
    .slice(0, 12)
}

function bounds(map: Heatmap, area: ScreenshotRegion) {
  if (map.right < 0) return null
  return {
    x: area.x + map.left,
    y: area.y + map.top,
    width: map.right - map.left + 1,
    height: map.bottom - map.top + 1,
  }
}

function alphaChannel(image: Screenshot, offset: number) {
  return image.channels === 4 ? image.pixels.readUInt8(offset + 3) : 255
}

// Compare and render in one pass. Region-local tile coordinates are mapped back
// to the full screenshot only when constructing the final evidence.
function comparePixels(
  first: Screenshot,
  second: Screenshot,
  area: ScreenshotRegion,
  options: DiffOptions,
) {
  const { x, y, width, height } = area
  const { channelTolerance = 0, image = false, details = false } = options
  const map = details ? createHeatmap(area) : undefined
  const diffStride = width * 3 + 1
  const overlay = image ? { scanlines: Buffer.alloc(diffStride * height), second } : undefined
  let changedPixels = 0
  let sumDelta = 0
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
      const alpha = Math.abs(alphaChannel(first, firstOffset) - alphaChannel(second, secondOffset))
      const different = Math.max(redDelta, greenDelta, blueDelta, alpha) > channelTolerance
      sumDelta += redDelta + greenDelta + blueDelta + alpha
      if (different) {
        changedPixels++
        markChange(map, col, row)
      }
      if (overlay) {
        writeDiffPixel(overlay, row * diffStride + 1 + col * 3, secondOffset, different)
      }
    }
  }
  return { changedPixels, sumDelta, map, scanlines: overlay?.scanlines }
}

function comparisonArea(
  first: Screenshot,
  second: Screenshot,
  region?: ScreenshotRegion,
): ScreenshotRegion {
  if (first.width !== second.width || first.height !== second.height)
    throw Error('Capturas com dimensões diferentes')
  const { x, y, width, height } = region ?? { x: 0, y: 0, width: first.width, height: first.height }
  if (x + width > first.width || y + height > first.height) throw Error('Região fora da captura')

  return { x, y, width, height }
}

/** Compare screenshot pixels and optionally build a PNG with highlighted changes. */
export function pixelDiff(first: Screenshot, second: Screenshot, options: DiffOptions = {}) {
  const area = comparisonArea(first, second, options.region)
  const { width, height } = area
  const { changedPixels, sumDelta, map, scanlines } = comparePixels(first, second, area, options)
  const metrics: DiffMetrics = {
    area,
    changedPixels,
    pixelRatio: changedPixels / (width * height),
    meanAbsoluteChannelDelta: sumDelta / (width * height * 4),
  }
  if (map) {
    metrics.bounds = bounds(map, area)
    metrics.regions = changedRegions(map, area)
  }
  return {
    metrics,
    png: scanlines && changedPixels ? encodeDiff(width, height, scanlines) : undefined,
  }
}
