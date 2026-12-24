import { inflateRawSync } from 'node:zlib'

const maxOutput = 8 * 1024 * 1024
const maxFiles = 50
const unreadable = () => new Error('Arquivo compactado ilegível.')

/** Position of the central directory, searched from the end as the format requires. */
function directory(data: Buffer) {
  const end = data.lastIndexOf(Buffer.from('PK\u0005\u0006', 'latin1'))
  if (end < 0) throw unreadable()
  return { count: data.readUInt16LE(end + 10), start: data.readUInt32LE(end + 16) }
}

/** Text of the files whose name ends with `suffix`. Nothing is written to disk. */
export function readZipped(data: Buffer, suffix: string): string[] {
  try {
    return texts(data, suffix)
  } catch {
    throw unreadable()
  }
}
function texts(data: Buffer, suffix: string) {
  const { count, start } = directory(data)
  const found: string[] = []
  let at = start
  for (let index = 0; index < count; index++) {
    if (data.readUInt32LE(at) !== 0x02014b50 || found.length > maxFiles) throw unreadable()
    const nameSize = data.readUInt16LE(at + 28)
    const name = data.toString('utf8', at + 46, at + 46 + nameSize)
    if (name.endsWith(suffix)) found.push(extract(data, at))
    at += 46 + nameSize + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
  return found
}
function extract(data: Buffer, at: number) {
  const method = data.readUInt16LE(at + 10)
  const local = data.readUInt32LE(at + 42)
  const from = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
  const body = data.subarray(from, from + data.readUInt32LE(at + 20))
  if (method === 0) return body.toString('utf8')
  if (method !== 8) throw unreadable()
  return inflateRawSync(body, { maxOutputLength: maxOutput }).toString('utf8')
}
