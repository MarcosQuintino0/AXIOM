/**
 * Builds portable skill packages (usage and engineering) from the single sources in `skills/`,
 * `engineering-skills/` and `docs/`. Never changes the originals, never rewrites their wording and
 * never carries the author's permissions (AGENTS.md, governance, ADRs). Only local link
 * destinations are recalculated for the public `skills/<name>` layout; any leak rejects the package.
 * Usage: npx tsx scripts/perfis.ts --saida EMPTY_FOLDER_OUTSIDE_CHECKOUT [--perfil uso|engenharia|todos]
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readRevision } from './profile-revision.js'
import { distributionPath, listSkillSources, type SkillRoot } from './skill-sources.js'
import { stagePackage } from './stage-package.js'

type ProfileName = 'uso' | 'engenharia'
type Group = ProfileName | 'seguranca'

export const ENGINEERING_SKILLS = [
  'qa-arquitetura',
  'qa-avaliar-skill',
  'qa-desenvolver',
  'qa-evoluir',
  'qa-qualidade',
] as const

/** Restricted skills: never shipped in a generated package. */
export const RESTRICTED_SKILLS = [
  'qa-performance',
  'qa-performance-api',
  'qa-performance-tela',
  'qa-seguranca',
  'qa-seguranca-codigo',
  'qa-seguranca-relatorio',
] as const

export const USAGE_SKILLS = [
  'qa-atualizar',
  'qa-automatizar',
  'qa-automatizar-api',
  'qa-automatizar-tela',
  'qa-comparar',
  'qa-coordenar',
  'qa-documentar',
  'qa-explorar',
  'qa-forensics',
  'qa-impacto',
  'qa-inteligencia',
  'qa-investigar',
  'qa-metricas',
  'qa-onboarding',
  'qa-planejar',
  'qa-projeto',
  'qa-regressao',
  'qa-release-notes',
  'qa-reportar',
  'qa-retestar',
  'qa-revisar',
  'qa-test-doctor',
] as const

const PROFILE_GROUPS: readonly [Group, readonly string[]][] = [
  ['uso', USAGE_SKILLS],
  ['engenharia', ENGINEERING_SKILLS],
  ['seguranca', RESTRICTED_SKILLS],
]

/** Physical root of each group: internal skills never share a folder with operational ones. */
const GROUP_ROOT: Record<Group, SkillRoot> = {
  uso: 'skills',
  seguranca: 'skills',
  engenharia: 'engineering-skills',
}

/** Documents excluded from every package: author governance, security scope and decision records. */
const EXCLUDED_DOCS = ['docs/governanca/', 'docs/seguranca/', 'docs/arquitetura/decisoes/']
/** Documents about maintaining the kit, excluded from the usage package. */
const ENGINEERING_DOCS = ['docs/engenharia/', 'docs/arquitetura/']

/** Text that grants or points to the author's permissions, in any wording variant detected. */
const FORBIDDEN_GRANTS: readonly RegExp[] = [
  /sem (?:pedir|solicitar) (?:nova )?(?:autoriza|permiss)/iu,
  /n[ãa]o (?:peça|pe[cç]a|solicite) (?:nova )?(?:autoriza|permiss)/iu,
  /fluxo (?:permitido|autorizado)/iu,
  /\bintegr(?:ar|e) (?:(?:o|os) )?PRs?\b/iu,
  /dispensam? (?:nova )?autoriza/iu,
  /autoriz\S* (?:de forma )?permanente/iu,
  /npm run (?:entrega|integrar)\b/u,
]

/** Maintenance guidance that must not appear in the sources of the usage package. */
const USAGE_LEAKS: readonly RegExp[] = [
  new RegExp(String.raw`\b(?:${[...ENGINEERING_SKILLS, ...RESTRICTED_SKILLS].join('|')})\b`, 'u'),
  /desenvolver (?:a própria AXIOM|o próprio QA Intelligence|o núcleo)/iu,
  /(?:política|permissões) do projeto/iu,
  /\bAGENTS\.md\b|\bCONTRIBUTING\.md\b|engineering-skills/u,
]

/** Link targets that point to the author's policy; a skill source linking to them is rejected. */
const POLICY_TARGET = /^(?:AGENTS\.md|CONTRIBUTING\.md)$/u

const UNLINKED_SUFFIX = ' (não incluído neste pacote)'
const LINK = /(!?)\[([^[\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/gu
const UNSUPPORTED_LINK =
  /^ {0,3}\[[^\]\n]+\]:\s*\S|<a\s[^>]*href\s*=|\[[^\]\n]*\[[^\]\n]*\][^\]\n]*\]\(|<\.\.?\/[^>]+>/imu
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|#)/iu

interface PackagedFile {
  path: string
  sha256: string
  bytes: number
}

export interface Manifest {
  profile: ProfileName
  skills: string[]
  source: { revision: string | null; digest: string; files: number }
  files: PackagedFile[]
  /** Links whose destination was recalculated for the public `skills/<name>` layout. */
  relinked: number
  unlinked: { origin: string; target: string }[]
}

interface Build {
  manifest: Manifest
  /** Source folder of each packaged skill, relative to the checkout. */
  folders: Map<string, string>
  leaks: string[]
}

const posix = (path: string): string => path.split(sep).join('/')
const sha256 = (content: string | Buffer): string =>
  createHash('sha256').update(content).digest('hex')

function decodeTarget(raw: string): string | null {
  try {
    return decodeURI(raw)
  } catch {
    return null
  }
}

function groupMap(groups: readonly [Group, readonly string[]][]): Map<string, Group> {
  const map = new Map<string, Group>()
  for (const [group, names] of groups) {
    for (const name of names) {
      if (map.has(name)) throw new Error(`Skill classified twice: ${name}`)
      map.set(name, group)
    }
  }
  return map
}

/**
 * Checks that every skill in both source roots belongs to exactly one profile group and lives in
 * the root of that group (`engineering-skills/` for engineering, `skills/` for the others).
 */
export function classifySkills(
  root: string,
  groups: readonly [Group, readonly string[]][] = PROFILE_GROUPS,
): Record<string, Group> {
  const catalog = listSkillSources(root).filter((source) =>
    existsSync(join(root, source.folder, 'SKILL.md')),
  )
  const map = groupMap(groups)
  const names = catalog.map((source) => source.name)
  const orphans = names.filter((name) => !map.has(name))
  const missing = [...map.keys()].filter((name) => !names.includes(name))
  if (orphans.length || missing.length) {
    throw new Error(
      `Catalog mismatch. Without profile: ${orphans.join(', ') || '-'}. Missing: ${missing.join(', ') || '-'}.`,
    )
  }
  const misplaced = catalog.filter(
    (source) => GROUP_ROOT[map.get(source.name) ?? 'uso'] !== source.root,
  )
  if (misplaced.length)
    throw new Error(`Skill in the wrong source root: ${misplaced.map((s) => s.folder).join(', ')}`)
  return Object.fromEntries(names.map((name) => [name, map.get(name) ?? 'uso']))
}

function allowed(target: string, build: Build): boolean {
  const [base = '', name = ''] = target.split('/')
  if (base === 'skills' || base === 'engineering-skills')
    return build.folders.get(name) === `${base}/${name}`
  if (base !== 'docs') return false
  if (EXCLUDED_DOCS.some((prefix) => target.startsWith(prefix))) return false
  return !(build.manifest.profile === 'uso' && ENGINEERING_DOCS.some((p) => target.startsWith(p)))
}

function listFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    return entry.isDirectory() ? listFiles(path) : entry.isFile() ? [path] : []
  })
}

/** Resolves junctions and symbolic links of the nearest existing ancestor. */
function realPath(path: string): string {
  const absolute = resolve(path)
  if (existsSync(absolute)) return realpathSync.native(absolute)
  const parent = dirname(absolute)
  return parent === absolute ? absolute : join(realPath(parent), basename(absolute))
}

function validateOutput(root: string, output: string): void {
  const rel = relative(realPath(root), realPath(output))
  if (!rel || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))) {
    throw new Error('Output must be outside the checkout.')
  }
  if (existsSync(output) && readdirSync(output).length)
    throw new Error('Output must be an empty folder.')
}

const isSkillSource = (path: string, build: Build): boolean =>
  [...build.folders.values()].some((folder) => path.startsWith(folder + '/'))

/** Destination rewritten only when the public layout changes the relative path. */
function relink(origin: string, target: string, destination: string, build: Build): string {
  const hash = destination.includes('#') ? destination.slice(destination.indexOf('#')) : ''
  const packaged = posix(relative(dirname(distributionPath(origin)), distributionPath(target)))
  if (packaged === posix(relative(dirname(origin), target))) return destination
  build.manifest.relinked += 1
  return encodeURI(packaged) + hash
}

function resolveLink(root: string, origin: string, destination: string) {
  const decoded = decodeTarget(destination.split('#')[0] ?? '')
  if (decoded === null) return { target: destination, exists: false }
  const target = posix(relative(root, resolve(root, dirname(origin), decoded)))
  const absolute = join(root, target)
  const exists = !target.startsWith('..') && existsSync(absolute) && statSync(absolute).isFile()
  return { target, exists }
}

function createLinkResolver(root: string, build: Build, queue: string[]) {
  const seen = new Set(queue)
  return (origin: string, text: string): string => {
    if (UNSUPPORTED_LINK.test(text))
      throw new Error(`Unsupported link syntax (reference or HTML) in ${origin}`)
    return text.replace(LINK, (whole: string, ...groups: string[]) => {
      const [bang = '', label = '', destination = '', title = ''] = groups
      if (EXTERNAL.test(destination)) return whole
      const { target, exists } = resolveLink(root, origin, destination)
      if (POLICY_TARGET.test(target) && isSkillSource(origin, build))
        build.leaks.push(`${origin}: link to ${target}`)
      if (!exists || !allowed(target, build)) {
        build.manifest.unlinked.push({ origin, target })
        return label + UNLINKED_SUFFIX
      }
      if (!seen.has(target)) {
        seen.add(target)
        queue.push(target)
      }
      return `${bang}[${label}](${relink(origin, target, destination, build)}${title})`
    })
  }
}

/** Rejects a package whose text still grants or points to the author's permissions. */
export function findGrants(folder: string): string[] {
  return listFiles(folder).flatMap((file) => {
    const text = readFileSync(file, 'utf8')
    return FORBIDDEN_GRANTS.filter((pattern) => pattern.test(text)).map(
      (pattern) => `${posix(relative(folder, file))}: ${pattern.source}`,
    )
  })
}

/** Lists maintenance guidance found in a usage source, whatever the sentence around it. */
export function findUsageLeaks(path: string, text: string): string[] {
  return USAGE_LEAKS.filter((pattern) => pattern.test(text)).map(
    (pattern) => `${path}: ${pattern.source.slice(0, 60)}`,
  )
}

function copySources(root: string, build: Build, output: string): string[] {
  const queue = [...build.folders.values()].flatMap((folder) =>
    listFiles(join(root, folder)).map((file) => posix(relative(root, file))),
  )
  const resolveLinks = createLinkResolver(root, build, queue)
  const sources: string[] = []
  for (let index = 0; index < queue.length; index += 1) {
    const path = queue[index]
    if (!path) throw new Error('Missing source path')
    const content = readFileSync(join(root, path))
    sources.push(`${path}\0${sha256(content)}`)
    if (build.manifest.profile === 'uso')
      build.leaks.push(...findUsageLeaks(path, content.toString('utf8')))
    const destination = join(output, distributionPath(path))
    mkdirSync(dirname(destination), { recursive: true })
    if (path.endsWith('.md'))
      writeFileSync(destination, resolveLinks(path, content.toString('utf8')))
    else copyFileSync(join(root, path), destination)
  }
  return sources.sort()
}

function checkPackage(output: string, build: Build): void {
  const problems = [
    ...build.leaks.map((item) => `maintenance leak ${item}`),
    ...verifyLinks(output).map((item) => `broken link ${item}`),
    ...findGrants(output).map((item) => `author permission ${item}`),
  ]
  if (problems.length)
    throw new Error(`Profile ${build.manifest.profile} rejected: ${problems.join('; ')}`)
}

function startBuild(root: string, profile: ProfileName): Build {
  const skills = [...(profile === 'uso' ? USAGE_SKILLS : ENGINEERING_SKILLS)]
  const sources = new Map(listSkillSources(root).map((source) => [source.name, source.folder]))
  return {
    manifest: {
      profile,
      skills,
      source: { revision: readRevision(root), digest: '', files: 0 },
      files: [],
      relinked: 0,
      unlinked: [],
    },
    folders: new Map(skills.map((name) => [name, sources.get(name) ?? `skills/${name}`])),
    leaks: [],
  }
}

/** Generates one profile in `output`, following local links from the profile skills. */
export function generateProfile(root: string, profile: ProfileName, output: string): Manifest {
  classifySkills(root)
  validateOutput(root, output)
  return stagePackage(output, (stage) => {
    const build = startBuild(root, profile)
    const { manifest } = build
    const sources = copySources(root, build, stage)
    manifest.source.digest = sha256(sources.join('\n'))
    manifest.source.files = sources.length
    writeFileSync(join(stage, 'README.md'), readme(profile, manifest.skills))
    checkPackage(stage, build)
    for (const file of listFiles(stage).sort()) {
      const content = readFileSync(file)
      manifest.files.push({
        path: posix(relative(stage, file)),
        sha256: sha256(content),
        bytes: content.length,
      })
    }
    writeFileSync(join(stage, 'perfil.json'), JSON.stringify(manifest, null, 2) + '\n')
    return manifest
  })
}

function readme(profile: ProfileName, skills: readonly string[]): string {
  const purpose =
    profile === 'uso'
      ? 'Skills operacionais de QA funcional. Este pacote não altera a AXIOM.'
      : 'Skills para desenvolver e avaliar o próprio kit. As regras de integração do repositório de origem não acompanham o pacote.'
  return [
    `# Perfil ${profile}`,
    '',
    purpose,
    '',
    'Os produtos investigados e o Git permanecem somente leitura. Cada commit, push, integração ou alteração fora da área de QA exige autorização explícita do usuário para a operação, o repositório e a branch. Este pacote não concede permissões. Missões de segurança ficam fora dele.',
    '',
    ...skills.map((name) => `- [${name}](skills/${name}/SKILL.md)`),
    '',
  ].join('\n')
}

/** Lists local links that do not resolve inside the package. */
function validLink(folder: string, file: string, destination: string) {
  const decoded = decodeTarget(destination.split('#')[0] ?? '')
  if (decoded === null) return false
  const target = resolve(dirname(file), decoded)
  const rel = relative(folder, target)
  return !rel.startsWith('..') && !isAbsolute(rel) && existsSync(target)
}

/** Report unresolved local links in all generated Markdown files. */
export function verifyLinks(folder: string): string[] {
  const broken: string[] = []
  for (const file of listFiles(folder).filter((path) => path.endsWith('.md'))) {
    for (const [, , , destination] of readFileSync(file, 'utf8').matchAll(LINK)) {
      if (!destination || EXTERNAL.test(destination)) continue
      if (!validLink(folder, file, destination)) {
        broken.push(`${posix(relative(folder, file))} -> ${destination}`)
      }
    }
  }
  return broken
}

function main(args: string[]): void {
  const value = (name: string): string | undefined => {
    const position = args.indexOf(name)
    return position >= 0 ? args[position + 1] : undefined
  }
  const output = value('--saida')
  const choice = value('--perfil') ?? 'todos'
  if (!output || !['uso', 'engenharia', 'todos'].includes(choice)) {
    throw new Error('Usage: tsx scripts/perfis.ts --saida FOLDER [--perfil uso|engenharia|todos]')
  }
  const root = fileURLToPath(new URL('..', import.meta.url))
  const profiles: ProfileName[] =
    choice === 'todos' ? ['uso', 'engenharia'] : [choice === 'uso' ? 'uso' : 'engenharia']
  validateOutput(root, output)
  stagePackage(output, (stage) => {
    for (const profile of profiles) {
      const destination = profiles.length > 1 ? join(output, profile) : output
      const manifest = generateProfile(
        root,
        profile,
        profiles.length > 1 ? join(stage, profile) : stage,
      )
      console.log(
        `${profile}: ${manifest.skills.length} skills, ${manifest.files.length} files, ` +
          `source ${manifest.source.revision ?? 'unknown'}, ${manifest.unlinked.length} unlinked -> ${destination}`,
      )
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
}
