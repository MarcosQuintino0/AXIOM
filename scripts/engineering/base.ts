import { execFileSync } from 'node:child_process'

/** Read a Git value without shell interpolation. */
export function git(root: string, ...args: string[]) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }).trim()
}

function blobs(root: string, revision: string, paths: string[]) {
  if (!/^[a-f0-9]{40}$/i.test(revision)) throw new Error('Invalid architecture base revision.')
  const tree = git(root, 'ls-tree', '-r', '-z', revision, '--', ...paths)
  return tree.split('\0').flatMap((row) => {
    const match = /^100\d{3} blob ([\da-f]+)\t([^\n]+)$/.exec(row)
    if (!match?.[1] || !match[2] || !/(\.ts|\.mjs|\.md|\.json)$/.test(match[2])) return []
    return [{ id: match[1], path: match[2] }]
  })
}

/** Resolve base files by object ID in one batch, without materializing or running older code. */
export function readBase(root: string, revision: string | undefined, paths: string[]) {
  if (!revision) return null
  const entries = blobs(root, revision, paths)
  const files = new Map<string, string>()
  if (!entries.length) return files
  const buffer = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: entries.map((entry) => entry.id).join('\n') + '\n',
    maxBuffer: 32 * 1024 * 1024,
  })
  let offset = 0
  for (const entry of entries) {
    const newline = buffer.indexOf(10, offset)
    const [id, kind, bytes] = buffer.toString('utf8', offset, newline).split(' ')
    const end = newline + 1 + Number(bytes)
    if (id !== entry.id || kind !== 'blob' || buffer[end] !== 10)
      throw new Error('Invalid base object for ' + entry.path)
    files.set(entry.path, buffer.toString('utf8', newline + 1, end))
    offset = end + 1
  }
  return files
}
