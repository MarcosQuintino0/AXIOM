/** Short list of what a delivery changed: file, function and how many places use it. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { gitText } from './copies.js'
import { hasData, isGenerated, isTest, languages } from './file-kinds.js'
import { linesWith } from './grep.js'

export interface Change {
  /** Short name of the repository, as in the room. */
  repository: string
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
  /** Each one with the repository before it. */
  files: string[]
}

/** Two repositories may have the same path, so a file is always named with its repository. */
export const placeOf = ({ repository, file }: Pick<Change, 'repository' | 'file'>) =>
  repository ? `${repository}/${file}` : file

const scriptFunctions = String.raw`^[[:space:]]*((export[[:space:]]+)?(default[[:space:]]+)?(async[[:space:]]+)?(function|class|const|let)[[:space:]]+[A-Za-z_$][A-Za-z0-9_$]*.*|(public|private|protected|static|async|get|set|readonly)?[[:space:]]*[A-Za-z_$][A-Za-z0-9_$]*\([^;]*\)[^;]*\{)$`

const keywords = new Set(
  'if elif elseif foreach using with lock synchronized when match until for while switch catch constructor __construct __init__ return function class const let var func def public private protected static async export default final void int string bool boolean new type interface struct get set readonly else try do fn impl pub self this'.split(
    ' ',
  ),
)

/** Name of the function in the line that Git shows beside a change. */
export function functionName(context: string) {
  const line = context.replace(/^\s*func\s*\([^)]*\)\s*/, 'func ')
  const called = line.match(/([A-Za-z_$][\w$]*)\s*(?:\(|=\s*(?:async\s*)?\(|<[^>]*>\()/)
  const named = line.match(
    /\b(?:function|class|const|let|var|func|fun|def|type|interface|struct|fn)\s+([A-Za-z_$][\w$]*)/,
  )
  const name = named?.[1] ?? called?.[1] ?? ''
  return keywords.has(name) ? '' : name
}

const comment = /^\s*(?:\/\/|\/?\*|#|--|import\b|using\b|use\b|package\b|require\b)/
/** In these, a name with a capital letter is also data. In the others, it is a type. */
const capitals = /\.(?:go|cs)$/
/** A name that is not being called. What comes before it says whether it belongs to something. */
const word = /(\.|->)?\b([A-Za-z_]\w{3,})\b(?!\s*(?:<[^<>]*>)?\()/g

/** In the code of a screen, `className="a"` and `onClick={save}` are names of the screen. */
const screen = /\.(?:[jt]sx|vue|svelte|astro|html?)$/i
const attribute = /(?<=\s|^)[\w:@.*()[\]#-]+(?==["'{])/g

/** Names of more than one word in the lines of one change, all in the same spelling. */
function dataIn(file: string, lines: readonly string[]) {
  const names = lines
    .filter((line) => !comment.test(line))
    .map((line) => (screen.test(file) ? line.replaceAll(attribute, '') : line))
    .flatMap((line) => [...line.matchAll(word)])
    .filter(([, owner, name = '']) => owner || capitals.test(file) || !/^[A-Z][a-z]/.test(name))
    .map(([, , name = '']) => name.replaceAll(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase())
    .map((name) => name.split('_').filter(Boolean))
    .filter((words) => words.length > 1)
  return [...new Set(names.map((words) => words.join('_')))]
}

/** Each way to define something. What is not a name here, as in `if (x) {`, leaves later. */
const definitions = [
  /^[+-]\s*(?:(?:export|default|async|public|private|protected|internal|static|abstract|final|override|pub|suspend|open)\s+)*(?:func|fun|def|function|class|fn|interface|struct)\b/,
  // In Java and in its relatives, a method has its type and no word that says what it is.
  /^[+-]\s*(?:public|private|protected|internal)\s[^=;(]*\w\s*\(/,
  // `export const add = (one, two) =>` and, inside a class, `add(one, two) {`.
  /^[+-]\s*(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\((?:[^()]|\([^()]*\))*\)\s*(?::[^=]+)?=>|[\w$]+\s*=>)/,
  /^[+-]\s+(?!(?:if|for|foreach|while|switch|catch|with)\b)(?:async\s+|static\s+)*[\w$]+\s*\([^;]*\)\s*(?::[^;{]+)?\{\s*$/,
]

/** Read the text of `git diff`. */
export function readDiff(diff: string, repository = ''): Change[] {
  const changes: Change[] = []
  for (const part of diff.split(/^diff --git /m).slice(1)) {
    // Git puts a tab after a name that has a space.
    const file = (
      part.match(/^\+\+\+ b\/(.+)$/m)?.[1] ??
      part.match(/^rename to (.+)$/m)?.[1] ??
      part.match(/^--- a\/(.+)$/m)?.[1] ??
      part.match(/^a\/(.+?) b\//)?.[1] ??
      ''
    ).trim()
    const body = part.split('\n')
    const contexts = [...part.matchAll(/^@@ [^@]* @@ ?(.*)$/gm)].map((it) =>
      functionName(it[1] ?? ''),
    )
    // What was born or left in this delivery is not around any line: it is one of them.
    const defined = body
      .filter((line) => definitions.some((it) => it.test(line)))
      .map((line) => functionName(line.slice(1)))
    const lines = [...part.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap((it) =>
      Array.from({ length: Number(it[2] ?? 1) }, (_, index) => Number(it[1]) + index),
    )
    const changed = body.filter((line) => /^[+-](?![+-]{2} )/.test(line))
    changes.push({
      repository,
      file,
      lines,
      data: hasData(file)
        ? dataIn(
            file,
            changed.map((line) => line.slice(1)),
          )
        : [],
      functions: [...new Set([...contexts, ...defined])].filter(Boolean),
      added: body.filter((line) => /^\+(?!\+\+ )/.test(line)).length,
      removed: body.filter((line) => /^-(?!-- )/.test(line)).length,
      test: isTest(file),
      generated: isGenerated(file),
    })
  }
  return changes
}

/** Changes between two commits of one copy. */
export async function changesBetween(copy: string, before: string, after: string, repository = '') {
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
  return readDiff(await gitText(copy, ...settings, 'diff', ...options), repository)
}

/** Places that use each name, without the line that defines it and without tests. */
export async function usesOf(copy: string, commit: string, changes: readonly Change[]) {
  const own = changes.filter(({ test, generated }) => !test && !generated)
  const uses = new Map(
    own.flatMap(({ repository, functions }) =>
      functions.map((name) => [name, { repository, lines: 0, files: new Set<string>() }]),
    ),
  )
  const names = [...uses.keys()].map((name) => name.replaceAll('$', String.raw`\$`))
  for (const line of await linesWith(copy, commit, names, '-n')) {
    const [, file = '', text = ''] = /^(.*?):\d+:(.*)$/s.exec(line) ?? []
    if (!file || isTest(file)) continue
    for (const name of new Set(text.match(/[\w$]+/g))) {
      const use = uses.get(name)
      if (!use || isDefinition(text, name)) continue
      use.lines++
      use.files.add(placeOf({ repository: use.repository, file }))
    }
  }
  return [...uses]
    .map(([name, { lines, files }]): Use => ({ name, count: lines, files: [...files] }))
    .toSorted((one, two) => two.count - one.count)
}

const isDefinition = (line: string, name: string) =>
  new RegExp(
    String.raw`\b(?:func(?:\s*\([^)]*\))?|fun|def|function|class|fn|const|let)\s+${name.replaceAll('$', String.raw`\$`)}\b`,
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
