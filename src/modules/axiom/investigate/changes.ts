/** Short list of what a delivery changed: file, function and how many places use it. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { git, gitText } from './copies.js'

export interface Change {
  file: string
  /** Names around the changed lines, or empty when Git does not recognise the language. */
  functions: string[]
  /** Numbers of the new lines in the delivered file. */
  lines: number[]
  /** Names of data in the changed lines, as `percent_done`. A name of one word is too common. */
  data: string[]
  added: number
  removed: number
  test: boolean
  /** Generated or of dependencies. It is counted and not listed. */
  generated: boolean
}
export interface Use {
  name: string
  count: number
  files: string[]
}

/** A folder of tests or the ending that each language gives to their files. */
const testFile =
  /(?:^|\/)(?:tests?|__tests__|__mocks__|e2e|fixtures?|mocks?|testdata)\/|[._-](?:tests?|specs?|e2e|cy)\.\w+$|(?:^|\/)(?:test_[^/]*|conftest)\.py$|(?<=[a-z\d])(?:Tests?|IT)\.(?:java|kt|cs|php|scala)$/
/** A `vendor` inside the code of the product is a subject, such as who sells something. */
const generatedFile =
  /(?:^|\/)(?:node_modules|generated)\/|^(?!(?:.*\/)?(?:src|app|lib|internal)\/)(?:.*\/)?(?:dist|vendor|build)\/|(?:\.lock|\.lockb|-lock\.\w+|\.(?:min|gen)\.\w+|\.snap|\.map|\.sum)$/i
/** Whether the file is the product itself, and not what checks it or what a program wrote. */
export const isOwn = (file: string) => !testFile.test(file) && !generatedFile.test(file)
/** Languages that Git knows how to read, so that each change says in which function it is. */
const languages: Readonly<Record<string, string>> = {
  go: 'golang',
  java: 'java',
  kt: 'kotlin',
  php: 'php',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  cs: 'csharp',
  ts: 'axiomscript',
  tsx: 'axiomscript',
  js: 'axiomscript',
  jsx: 'axiomscript',
  mjs: 'axiomscript',
  vue: 'axiomscript',
}
/** Whether the file is in a language that has functions and values. */
export const isCode = (file: string) => (file.split('.').at(-1) ?? '') in languages
const scriptFunctions = String.raw`^[[:space:]]*((export[[:space:]]+)?(default[[:space:]]+)?(async[[:space:]]+)?(function|class|const|let)[[:space:]]+[A-Za-z_$][A-Za-z0-9_$]*.*|(public|private|protected|static|async|get|set|readonly)?[[:space:]]*[A-Za-z_$][A-Za-z0-9_$]*\([^;]*\)[^;]*\{)$`

const keywords = new Set(
  'if elif elseif foreach using with lock synchronized when match until for while switch catch return function class const let var func def public private protected static async export default final void int string bool boolean new type interface struct get set readonly else try do fn impl pub self this'.split(
    ' ',
  ),
)

/** Name of the function in the line that Git shows beside a change. */
export function functionName(context: string) {
  const line = context.replace(/^\s*func\s*\([^)]*\)\s*/, 'func ')
  const called = line.match(/([A-Za-z_$][\w$]*)\s*(?:\(|=\s*(?:async\s*)?\(|<[^>]*>\()/)
  const named = line.match(
    /\b(?:function|class|const|let|func|def|type|interface|struct|fn)\s+([A-Za-z_$][\w$]*)/,
  )
  const name = named?.[1] ?? called?.[1] ?? ''
  return keywords.has(name) ? '' : name
}

const comment = /^\s*(?:\/\/|\/?\*|#|--|import\b|using\b|use\b|package\b|require\b)/
/** In these, a name with a capital letter is also data. In the others, it is a type. */
const capitals = /\.(?:go|cs)$/
/** A name that is not being called. What comes before it says whether it belongs to something. */
const word = /(\.|->)?\b([A-Za-z_]\w{3,})\b(?!\s*(?:<[^<>]*>)?\()/g

/** Names of more than one word in the lines of one change, all in the same spelling. */
function dataIn(file: string, lines: readonly string[]) {
  const names = lines
    .filter((line) => !comment.test(line))
    .flatMap((line) => [...line.matchAll(word)])
    .filter(([, owner, name = '']) => owner || capitals.test(file) || !/^[A-Z][a-z]/.test(name))
    .map(([, , name = '']) => name.replaceAll(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase())
    .map((name) => name.split('_').filter(Boolean))
    .filter((words) => words.length > 1)
  return [...new Set(names.map((words) => words.join('_')))]
}

/** Read the text of `git diff`. */
export function readDiff(diff: string): Change[] {
  const changes: Change[] = []
  for (const part of diff.split(/^diff --git /m).slice(1)) {
    const file =
      part.match(/^\+\+\+ b\/(.+)$/m)?.[1] ??
      part.match(/^--- a\/(.+)$/m)?.[1] ??
      part.match(/^a\/(.+?) b\//)?.[1] ??
      ''
    const body = part.split('\n')
    const contexts = [...part.matchAll(/^@@ [^@]* @@ ?(.*)$/gm)].map((it) =>
      functionName(it[1] ?? ''),
    )
    // A function that was born in this delivery is not around any line: it is one of them.
    const born = body
      .filter((line) =>
        /^\+\s*(?:export\s+)?(?:async\s+)?(?:func|def|function|class|fn)\b/.test(line),
      )
      .map((line) => functionName(line.slice(1)))
    const lines = [...part.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap((it) =>
      Array.from({ length: Number(it[2] ?? 1) }, (_, index) => Number(it[1]) + index),
    )
    const changed = body.filter((line) => /^[+-](?![+-]{2} )/.test(line))
    changes.push({
      file: file.trim(),
      lines,
      data: isCode(file) ? dataIn(file, changed.map((line) => line.slice(1))) : [],
      functions: [...new Set([...contexts, ...born])].filter(Boolean),
      added: body.filter((line) => /^\+(?!\+\+ )/.test(line)).length,
      removed: body.filter((line) => /^-(?!-- )/.test(line)).length,
      test: testFile.test(file),
      generated: generatedFile.test(file),
    })
  }
  return changes
}

/** Changes between two commits of one copy. */
export async function changesBetween(copy: string, before: string, after: string) {
  const attributes = join(copy, '.git', 'axiom-attributes')
  writeFileSync(
    attributes,
    Object.entries(languages)
      .map(([extension, driver]) => `*.${extension} diff=${driver}\n`)
      .join(''),
  )
  const settings = [
    '-c',
    `core.attributesFile=${attributes.replaceAll('\\', '/')}`,
    '-c',
    `diff.axiomscript.xfuncname=${scriptFunctions}`,
  ]
  const options = ['--no-ext-diff', '--no-textconv', '--unified=0', '-M', before, after]
  return readDiff(await gitText(copy, ...settings, 'diff', ...options))
}

/** Places that use each name, without the file that defines it and without tests. */
export async function usesOf(copy: string, commit: string, changes: readonly Change[]) {
  const names = new Map<string, string>()
  for (const { file, functions, test, generated } of changes)
    if (!test && !generated) for (const name of functions) names.set(name, file)
  const uses: Use[] = []
  for (const name of names.keys()) {
    const found = await git(copy, 'grep', '-wIn', '-F', name, commit).catch(() => '')
    const places = found
      .split('\n')
      .filter(Boolean)
      .map((line) => line.slice(commit.length + 1))
      .map((line) => ({ file: line.split(':', 1)[0]!, line }))
      .filter(({ file, line }) => !testFile.test(file) && !isDefinition(line, name))
    uses.push({ name, count: places.length, files: [...new Set(places.map(({ file }) => file))] })
  }
  return uses.toSorted((one, two) => two.count - one.count)
}

const isDefinition = (line: string, name: string) =>
  new RegExp(
    String.raw`\b(?:func(?:\s*\([^)]*\))?|def|function|class|fn|const|let)\s+${name.replaceAll('$', String.raw`\$`)}\b`,
  ).test(line)

/** The list as the investigator reads it. */
export function changesText(changes: readonly Change[], uses: readonly Use[]) {
  const usesBy = new Map(uses.map((use) => [use.name, use]))
  const describe = (name: string) => {
    const use = usesBy.get(name)
    if (!use) return name
    const places = use.files.slice(0, 6).join(', ')
    const more = use.files.length > 6 ? ` e mais ${use.files.length - 6} arquivos` : ''
    return `${name} (${use.count ? `${use.count} usos: ${places}${more}` : 'nenhum uso pelo nome'})`
  }
  const main = changes.filter(({ test, generated }) => !test && !generated)
  const lines = main.flatMap(({ file, functions, added, removed }) => [
    `- ${file} (+${added} −${removed})`,
    ...functions.map((name) => `    ${describe(name)}`),
  ])
  const count = (kind: 'test' | 'generated') => changes.filter((it) => it[kind]).length
  const others = [
    count('test') ? `${count('test')} arquivos de teste` : '',
    count('generated') ? `${count('generated')} arquivos gerados ou de dependências` : '',
  ].filter(Boolean)
  if (others.length) lines.push(`- também mudaram ${others.join(' e ')}`)
  return lines.join('\n') || '- nenhuma diferença entre as versões'
}
