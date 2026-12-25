import { type Bitmap, decodePng, encodePng } from './png.js'

/** Smaller channel differences are antialiasing, not change. */
const TOLERANCE = 24

/** Value of one channel, or -1 outside the picture. */
const at = (image: Bitmap, column: number, row: number, channel: number): number =>
  column < image.width && row < image.height
    ? image.rgb[(row * image.width + column) * 3 + channel]!
    : -1

/** A pixel position. */
type Point = readonly [column: number, row: number]

const differs = (left: Bitmap, right: Bitmap, [column, row]: Point): boolean =>
  [0, 1, 2].some(
    (channel) =>
      Math.abs(at(left, column, row, channel) - at(right, column, row, channel)) > TOLERANCE,
  )

/** Dimmed changed picture with the differing pixels in red. */
function mark(changed: Bitmap, [column, row]: Point, hit: boolean, out: Bitmap): void {
  const start = (row * out.width + column) * 3
  for (const channel of [0, 1, 2]) {
    const value = at(changed, column, row, channel)
    const dimmed = value < 0 ? 255 : 160 + (value >> 2) + (value >> 3)
    out.rgb[start + channel] = hit ? (channel ? 0 : 220) : dimmed
  }
}

/**
 * Share of pixels that differ between the original and the changed picture, ignoring those that
 * already differ between the two readings of the original.
 */
export function comparePictures(first: Buffer, second: Buffer, changed: Buffer) {
  if (first.equals(changed)) return { percentage: 0, image: () => changed }
  const [before, again, after] = [decodePng(first), decodePng(second), decodePng(changed)]
  const width = Math.max(before.width, after.width)
  const height = Math.max(before.height, after.height)
  const out: Bitmap = { width, height, rgb: Buffer.alloc(width * height * 3) }
  let hits = 0
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++) {
      const point: Point = [column, row]
      const hit = differs(before, after, point) && !differs(before, again, point)
      if (hit) hits++
      mark(after, point, hit, out)
    }
  const percentage = Math.round((hits / (width * height)) * 10_000) / 100
  return { percentage, image: () => encodePng(out) }
}
