/**
 * Builds portable skill packages (usage and engineering) from the single source in `skills/` and `docs/`.
 * Never changes the originals and never carries the author's permissions (AGENTS.md, governance, ADRs).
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
  'qa-seguranca',
  'qa-seguranca-codigo',
  'qa-seguranca-relatorio',
] as const

export const USAGE_SKILLS = [
  'qa-atualizar',
  'qa-automatizar',
  'qa-automatizar-api',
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

/** Documents excluded from every package: author governance, security scope and decision records. */
const EXCLUDED_DOCS = ['docs/governanca/', 'docs/seguranca/', 'docs/arquitetura/decisoes/']
/** Documents about maintaining the kit, excluded from the usage package. */
const ENGINEERING_DOCS = ['docs/engenharia/', 'docs/arquitetura/']

/** Text that grants or points to the author's permissions. A package containing it is rejected. */
const FORBIDDEN_GRANTS: readonly RegExp[] = [
  /sem pedir (?:autoriza|permiss)/iu,
  /fluxo (?:permitido|autorizado)/iu,
  /\bintegr(?:ar|e) (?:(?:o|os) )?PRs?\b/iu,
  /dispensam? (?:nova )?autorização/iu,
  /autoriza\S* permanente/iu,
  /npm run (?:entrega|integrar)\b/u,
]

const UNLINKED_SUFFIX = ' (não incluído neste pacote)'
const LINK = /(!?)\[([^\[\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/gu
const UNSUPPORTED_LINK =
  /^ {0,3}\[[^\]\n]+\]:\s*\S|<a\s[^>]*href\s*=|\[[^\]\n]*\[[^\]\n]*\][^\]\n]*\]\(|<\.\.?\/[^>]+>/imu
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|#)/iu
const AGENTS = String.raw`\]\((?:\.\.\/)+AGENTS\.md\)`

interface Rewrite {
  id: string
  profiles: readonly ProfileName[]
  pattern: RegExp
  replacement: (origin: string) => string
  /** Fails the build when the source drifts and the rewrite no longer applies. */
  required?: boolean
}

const BOTH: readonly ProfileName[] = ['uso', 'engenharia']
const rx = (source: string): RegExp => new RegExp(source, 'gu')

const linkTo = (origin: string, target: string): string => posix(relative(dirname(origin), target))

/** Neutral replacements for sentences that depend on the author's policy. */
const REWRITES: readonly Rewrite[] = [
  {
    id: 'maintenance-pointer-usage',
    profiles: ['uso'],
    pattern: rx(
      String.raw` ?Para desenvolver o próprio QA Intelligence, siga \[a política do projeto${AGENTS}\.`,
    ),
    replacement: () => '',
  },
  {
    id: 'maintenance-pointer-engineering',
    profiles: ['engenharia'],
    pattern: rx(
      String.raw`Para desenvolver o próprio QA Intelligence, siga \[a política do projeto${AGENTS}\.`,
    ),
    replacement: (origin) =>
      `Para desenvolver o próprio QA Intelligence, use [qa-desenvolver](${linkTo(origin, 'skills/qa-desenvolver/SKILL.md')}).`,
  },
  {
    id: 'core-pointer-usage',
    profiles: ['uso'],
    pattern:
      /Para desenvolver o núcleo oficial, use\s+\[qa-desenvolver\]\(\.\.\/qa-desenvolver\/SKILL\.md\)\./gu,
    replacement: () => 'O pacote de uso não altera o núcleo oficial.',
  },
  {
    id: 'security-mission',
    profiles: BOTH,
    pattern: rx(
      String.raw`Uma missão de segurança segue a seção própria da \[política do projeto${AGENTS}\.`,
    ),
    replacement: () => 'Missões de segurança ficam fora deste pacote.',
  },
  {
    id: 'subagent-permissions',
    profiles: BOTH,
    pattern: rx(String.raw`As \[permissões do projeto${AGENTS} também valem para subagentes\.`),
    replacement: () => 'As autorizações concedidas pelo usuário também valem para subagentes.',
  },
  {
    id: 'project-permissions-pointer',
    profiles: BOTH,
    pattern: rx(String.raw`Consulte \[as permissões do projeto${AGENTS}\. `),
    replacement: () => '',
  },
  {
    id: 'allowed-flow-exception',
    profiles: BOTH,
    pattern: /Fora do fluxo (?:permitido|autorizado)(?: do QA Intelligence)?, cada /gu,
    replacement: () => 'Cada ',
  },
  ...developerRewrites(),
]

/** Rewrites of `qa-desenvolver`, which in the source carries the author's standing authorization. */
function developerRewrites(): Rewrite[] {
  const rule = (id: string, pattern: RegExp, text: string): Rewrite => ({
    id,
    profiles: ['engenharia'],
    pattern,
    replacement: () => text,
    required: true,
  })
  return [
    rule(
      'developer-description',
      /validar e integrar PRs na develop ou preparar uma candidata do kit\. Publicar exige autorização específica\./gu,
      'validar mudanças e preparar PRs ou uma candidata do kit. Commit, push, integração e publicação exigem autorização explícita do usuário.',
    ),
    rule(
      'developer-setup',
      /Para implementação, leia \[AGENTS\.md\]\([^)]*\) e \[branches\]\([^)]*\)\. Confira o remoto de envio, atualize as referências e use `npm run entrega` para localizar branches, alterações e reservas anteriores\./gu,
      'Para implementação, confirme com o usuário o repositório, a branch e as regras de versionamento do destino. Confira o remoto de envio e localize branches e alterações anteriores.',
    ),
    rule(
      'developer-commit',
      /Faça commit e push de cada etapa coerente na branch da tarefa sem pedir autorização no QA Intelligence\./gu,
      'Cada commit ou push exige autorização explícita do usuário para a operação, o repositório e a branch.',
    ),
    rule(
      'developer-merge',
      /Siga \[a integração\]\([^)]*\) para verificar a revisão exata, sair de rascunho, integrar e confirmar o resultado remoto\./gu,
      'Integrar um PR exige autorização explícita do usuário. Com ela, verifique a revisão exata e confirme o resultado remoto.',
    ),
    rule(
      'developer-closing',
      /(?<=## Encerrar a tarefa\r?\n\r?\n)[^\r\n]+/gu,
      'Informe PR, commit, testes e pendências. Remover worktrees ou branches exige autorização explícita do usuário. Preserve o trabalho de outras sessões.',
    ),
  ]
}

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
  rewrites: Record<string, number>
  unlinked: { origin: string; target: string }[]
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

/** Checks that every skill in the catalog belongs to exactly one profile group. */
export function classifySkills(
  root: string,
  groups: readonly [Group, readonly string[]][] = PROFILE_GROUPS,
): Record<string, Group> {
  const catalog = readdirSync(join(root, 'skills'), { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(join(root, 'skills', entry.name, 'SKILL.md')),
    )
    .map((entry) => entry.name)
    .sort()
  const map: Record<string, Group> = {}
  for (const [group, names] of groups) {
    for (const name of names) {
      if (map[name]) throw new Error(`Skill classified twice: ${name}`)
      map[name] = group
    }
  }
  const orphans = catalog.filter((name) => !map[name])
  const missing = Object.keys(map).filter((name) => !catalog.includes(name))
  if (orphans.length || missing.length) {
    throw new Error(
      `Catalog mismatch. Without profile: ${orphans.join(', ') || '-'}. Missing: ${missing.join(', ') || '-'}.`,
    )
  }
  return map
}

function allowed(target: string, profile: ProfileName, skills: readonly string[]): boolean {
  if (target.startsWith('skills/')) return skills.includes(target.split('/')[1] ?? '')
  if (!target.startsWith('docs/')) return false
  if (EXCLUDED_DOCS.some((prefix) => target.startsWith(prefix))) return false
  return !(profile === 'uso' && ENGINEERING_DOCS.some((prefix) => target.startsWith(prefix)))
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

/** Reads the checked-out commit from `.git` files, without running Git. */
export function readRevision(root: string): string | null {
  try {
    let gitDir = join(root, '.git')
    if (statSync(gitDir).isFile())
      gitDir = resolve(
        root,
        readFileSync(gitDir, 'utf8')
          .replace(/^gitdir:\s*/u, '')
          .trim(),
      )
    const commonFile = join(gitDir, 'commondir')
    const common = existsSync(commonFile)
      ? resolve(gitDir, readFileSync(commonFile, 'utf8').trim())
      : gitDir
    const head = readFileSync(join(gitDir, 'HEAD'), 'utf8').trim()
    const ref = /^ref:\s*(\S+)$/u.exec(head)?.[1]
    if (!ref) return /^[0-9a-f]{40,64}$/u.test(head) ? head : null
    for (const dir of [gitDir, common]) {
      if (existsSync(join(dir, ref))) return readFileSync(join(dir, ref), 'utf8').trim()
    }
    const packed = readFileSync(join(common, 'packed-refs'), 'utf8').split(/\r?\n/u)
    return packed.find((line) => line.endsWith(` ${ref}`))?.split(' ')[0] ?? null
  } catch {
    return null
  }
}

function applyRewrites(origin: string, text: string, manifest: Manifest): string {
  let result = text
  for (const rule of REWRITES) {
    if (!rule.profiles.includes(manifest.profile)) continue
    result = result.replace(rule.pattern, () => {
      manifest.rewrites[rule.id] = (manifest.rewrites[rule.id] ?? 0) + 1
      return rule.replacement(origin)
    })
  }
  return result
}

function createLinkRewriter(root: string, manifest: Manifest, queue: string[]) {
  const seen = new Set(queue)
  return (origin: string, text: string): string => {
    if (UNSUPPORTED_LINK.test(text))
      throw new Error(`Unsupported link syntax (reference or HTML) in ${origin}`)
    return applyRewrites(origin, text, manifest).replace(
      LINK,
      (whole: string, ...groups: string[]) => {
        const [, label = '', destination = ''] = groups
        if (EXTERNAL.test(destination)) return whole
        const decoded = decodeTarget(destination.split('#')[0] ?? '')
        const target =
          decoded === null
            ? destination
            : posix(relative(root, resolve(root, dirname(origin), decoded)))
        const absolute = join(root, target)
        const valid =
          decoded !== null &&
          !target.startsWith('..') &&
          existsSync(absolute) &&
          statSync(absolute).isFile() &&
          allowed(target, manifest.profile, manifest.skills)
        if (!valid) {
          manifest.unlinked.push({ origin, target })
          return label + UNLINKED_SUFFIX
        }
        if (!seen.has(target)) {
          seen.add(target)
          queue.push(target)
        }
        return whole
      },
    )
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

function copySources(root: string, manifest: Manifest, output: string): string[] {
  const queue = manifest.skills.flatMap((name) =>
    listFiles(join(root, 'skills', name)).map((file) => posix(relative(root, file))),
  )
  const rewrite = createLinkRewriter(root, manifest, queue)
  const sources: string[] = []
  for (let index = 0; index < queue.length; index += 1) {
    const path = queue[index] as string
    const content = readFileSync(join(root, path))
    sources.push(`${path}\0${sha256(content)}`)
    const destination = join(output, path)
    mkdirSync(dirname(destination), { recursive: true })
    if (path.endsWith('.md')) writeFileSync(destination, rewrite(path, content.toString('utf8')))
    else if (path === 'skills/qa-desenvolver/contracts/capabilities.json') {
      const text = content
        .toString('utf8')
        .replace(
          'Commit e push da tarefa em MarcosQuintino0/QA-inteligence dispensam nova autorização. Em outros projetos, exija autorização para cada operação, repositório e branch.',
          'Exija autorização explícita para cada operação de Git, repositório e branch.',
        )
      JSON.parse(text)
      writeFileSync(destination, text)
    } else copyFileSync(join(root, path), destination)
  }
  return sources.sort()
}

function checkPackage(output: string, manifest: Manifest): void {
  const problems = [
    ...verifyLinks(output).map((item) => `broken link ${item}`),
    ...findGrants(output).map((item) => `author permission ${item}`),
    ...REWRITES.filter(
      (rule) =>
        rule.required && rule.profiles.includes(manifest.profile) && !manifest.rewrites[rule.id],
    ).map((rule) => `required rewrite not applied: ${rule.id}`),
  ]
  if (problems.length)
    throw new Error(`Profile ${manifest.profile} rejected: ${problems.join('; ')}`)
}

/** Generates one profile in `output`, following local links from the profile skills. */
export function generateProfile(root: string, profile: ProfileName, output: string): Manifest {
  classifySkills(root)
  validateOutput(root, output)
  return stagePackage(output, (stage) => {
    const manifest: Manifest = {
      profile,
      skills: [...(profile === 'uso' ? USAGE_SKILLS : ENGINEERING_SKILLS)],
      source: { revision: readRevision(root), digest: '', files: 0 },
      files: [],
      rewrites: {},
      unlinked: [],
    }
    const sources = copySources(root, manifest, stage)
    manifest.source.digest = sha256(sources.join('\n'))
    manifest.source.files = sources.length
    writeFileSync(join(stage, 'README.md'), readme(profile, manifest.skills))
    checkPackage(stage, manifest)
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
      ? 'Skills operacionais de QA funcional. Este pacote não altera o QA Intelligence.'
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
export function verifyLinks(folder: string): string[] {
  const broken: string[] = []
  for (const file of listFiles(folder).filter((path) => path.endsWith('.md'))) {
    for (const [, , , destination] of readFileSync(file, 'utf8').matchAll(LINK)) {
      if (!destination || EXTERNAL.test(destination)) continue
      const decoded = decodeTarget(destination.split('#')[0] ?? '')
      const target = decoded === null ? null : resolve(dirname(file), decoded)
      const rel = target === null ? '..' : relative(folder, target)
      if (target === null || rel.startsWith('..') || isAbsolute(rel) || !existsSync(target)) {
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
    choice === 'todos' ? ['uso', 'engenharia'] : [choice as ProfileName]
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
