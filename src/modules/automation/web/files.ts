import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { digest } from '../../../core/shared/hash.js'
import { snapshot } from '../toolkit/files.js'

const TEMPLATE_SUFFIX = '.modelo'
const GENERATED =
  /^(?:tools\/resultados|test-results|playwright-report|\.auth|\.prova-tmp|node_modules)(?:\/|$)|^\.env$/

/** Where the kit writes what only it reads. */
export const RESULTS = 'tools/resultados'

/** The plan is written for the kit, so it lives with the tools and not beside the tests. */
export const PLAN_FILE = 'tools/plano.json'

/** How the standards read a web suite: screen tests whose case ID is a tag. */
export const SELECTION = { path: '.', profile: 'playwright', caseTags: true }

/** Folder of the template or optional models shipped beside this module. */
export function templateRoot(name: 'suite' | 'modelos') {
  return fileURLToPath(new URL('./' + name + '/', import.meta.url))
}

/** Template files as suite paths, without the suffix that keeps them out of this repository's build. */
export function templateFiles(folder = ''): { path: string; text: () => string }[] {
  const root = templateRoot('suite')
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? folder + '/' + entry.name : entry.name
    if (entry.isDirectory()) return templateFiles(path)
    return [
      {
        path: path.slice(0, -TEMPLATE_SUFFIX.length),
        text: () => readFileSync(join(root, path), 'utf8'),
      },
    ]
  })
}

/** Template files that implement the proof inside a suite. A changed copy would void the proof. */
export const MECHANISM = [
  'tools/prova/chamadas.ts',
  'tools/prova/falha.ts',
  'tools/prova/rede.ts',
  'tools/prova/sabotagem.ts',
  'tools/prova/sabotagem-alteracao.ts',
  'tools/prova/sabotagem-gravacao.ts',
]

/** Compare ignoring line endings, which Git may rewrite on checkout. */
export function sameAsTemplate(suite: string, path: string) {
  const target = join(suite, path)
  const template = templateFiles().find((file) => file.path === path)
  const normalized = (text: string) => text.replace(/\r\n/g, '\n')
  return (
    existsSync(target) &&
    !!template &&
    normalized(readFileSync(target, 'utf8')) === normalized(template.text())
  )
}

const SHARED = /^(?:telas|dados|suporte|tools)\/|^tests\/(?!.*\.spec\.ts$)/

/** Code and data that tests share, outside the spec files and the kit's own output. */
export const sharedFiles = (suite: string) =>
  snapshot(suite)
    .filter(({ path, kind }) => kind === 'file' && !GENERATED.test(path))
    .map(({ path }) => path)
    .filter((path) => SHARED.test(path) && path !== PLAN_FILE)

/** Identity of everything that can change a proof result. Notes for people cannot. */
export function suiteHash(suite: string) {
  const entries = snapshot(suite).filter(
    ({ path, kind }) => kind === 'file' && !GENERATED.test(path) && !path.endsWith('.md'),
  )
  return digest(JSON.stringify(entries.map(({ path, hash }) => [path, hash])))
}
