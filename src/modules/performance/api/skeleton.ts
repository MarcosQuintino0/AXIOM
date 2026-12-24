/** Starting files of a k6 project, copied from the reference document without overwriting. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const REFERENCE = new URL('../../../../docs/performance/esqueleto-k6.md', import.meta.url)

export interface SkeletonFile {
  /** Path relative to the k6 folder, with forward slashes. */
  caminho: string
  conteudo: string
}

/** A block names its file after the language, or in a `// path` first line. */
const BLOCK = /^```\w+(?: (\S+))?\n([\s\S]*?)^```$/gm
const FIRST_LINE = /^\/\/ (\S+\.\w+)\n/

/** The files written in the reference document. */
export function skeletonFiles(reference = readFileSync(REFERENCE, 'utf8')): SkeletonFile[] {
  return [...reference.replaceAll('\r\n', '\n').matchAll(BLOCK)].flatMap(([, named, conteudo]) => {
    const caminho = named ?? FIRST_LINE.exec(conteudo!)?.[1]
    return caminho ? [{ caminho, conteudo: conteudo! }] : []
  })
}

/** Write a file unless it exists; false when it was already there. */
function create(file: string, content: string): boolean {
  mkdirSync(dirname(file), { recursive: true })
  try {
    writeFileSync(file, content, { flag: 'wx' })
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return false
    throw error
  }
}

/** Create the skeleton in the folder chosen by the user and tell what was done, in Portuguese. */
export function createK6Skeleton(folder: string): string {
  const files = skeletonFiles()
  const kept = files.filter(({ caminho, conteudo }) => !create(join(folder, caminho), conteudo))
  const lines = [`Esqueleto k6 em ${folder}: ${files.length - kept.length} arquivo(s) criado(s).`]
  if (kept.length)
    lines.push(`Já existiam e não mudaram: ${kept.map(({ caminho }) => caminho).join(', ')}.`)
  lines.push('Troque rotas, campos, usuários e conferências pelos do sistema antes de medir.')
  return lines.join('\n')
}
