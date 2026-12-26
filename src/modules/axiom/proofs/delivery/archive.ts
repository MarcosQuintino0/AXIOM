/* A small ZIP writer. It follows the original format, without ZIP64, encryption or folders. */
import { crc32, deflateRawSync } from 'node:zlib'

export interface ArchiveEntry {
  /** Relative name with `/`. */
  name: string
  body: Buffer
}

const utf8Names = 0x0800
const version = 20
const compressed = /\.(?:png|jpe?g|webp|webm|mp4|pdf|docx)$/i

/** A name that could leave the folder of extraction is a programming error. */
function checkName(name: string): void {
  const parts = name.split('/')
  const unsafe = parts.some((part) => part === '' || part === '.' || part === '..')
  if (unsafe || /[\\:*?"<>|]|\p{Cc}/u.test(name)) throw new Error('Unsafe archive name')
}

/** Date and time in the format of the archive, which has steps of two seconds. */
function stamp(time: Date): { day: number; clock: number } {
  const year = Math.max(time.getUTCFullYear() - 1980, 0)
  return {
    day: (year << 9) | ((time.getUTCMonth() + 1) << 5) | time.getUTCDate(),
    clock: (time.getUTCHours() << 11) | (time.getUTCMinutes() << 5) | (time.getUTCSeconds() >> 1),
  }
}

/** Fields that the local and the central headers share. */
function shared(entry: ArchiveEntry, packed: Buffer, time: Date): Buffer {
  const header = Buffer.alloc(26)
  const { day, clock } = stamp(time)
  header.writeUInt16LE(version, 0)
  header.writeUInt16LE(utf8Names, 2)
  header.writeUInt16LE(packed === entry.body ? 0 : 8, 4)
  header.writeUInt16LE(clock, 6)
  header.writeUInt16LE(day, 8)
  header.writeUInt32LE(crc32(entry.body), 10)
  header.writeUInt32LE(packed.length, 14)
  header.writeUInt32LE(entry.body.length, 18)
  header.writeUInt16LE(Buffer.byteLength(entry.name), 22)
  return header
}

const signature = (value: number) => {
  const mark = Buffer.alloc(4)
  mark.writeUInt32LE(value)
  return mark
}

function centralHeader(common: Buffer, name: Buffer, offset: number): Buffer {
  const made = Buffer.alloc(2)
  made.writeUInt16LE(version)
  const rest = Buffer.alloc(14)
  rest.writeUInt32LE(offset, 10)
  return Buffer.concat([signature(0x02014b50), made, common, rest, name])
}

function ending(count: number, size: number, start: number): Buffer {
  const end = Buffer.alloc(18)
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(size, 8)
  end.writeUInt32LE(start, 12)
  return Buffer.concat([signature(0x06054b50), end])
}

/** Build a ZIP. Media is stored as it is, and text is compressed. Names never repeat. */
export function zipOf(entries: readonly ArchiveEntry[], time: Date): Buffer {
  if (new Set(entries.map((entry) => entry.name.toLowerCase())).size !== entries.length)
    throw new Error('Repeated archive name')
  const bodies: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    checkName(entry.name)
    const name = Buffer.from(entry.name)
    const packed = compressed.test(entry.name) ? entry.body : deflateRawSync(entry.body)
    const common = shared(entry, packed, time)
    const local = Buffer.concat([signature(0x04034b50), common, name])
    bodies.push(local, packed)
    directory.push(centralHeader(common, name, offset))
    offset += local.length + packed.length
  }
  const central = Buffer.concat(directory)
  return Buffer.concat([...bodies, central, ending(entries.length, central.length, offset)])
}
