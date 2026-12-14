import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildObservatory } from './observatory/report.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const folder = resolve(root, 'skills')
const names = readdirSync(folder, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
const files = names.map((name) => 'skills/' + name + '/SKILL.md')
const docs = [
  'README.md',
  'AGENTS.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'ROADMAP.md',
  '.github/pull_request_template.md',
  ...[
    'docs/engenharia',
    'docs/planos-futuros',
    'docs/governanca',
    'docs/releases',
    'docs/arquitetura/decisoes',
    'evals',
  ].flatMap((dir) =>
    readdirSync(resolve(root, dir), { recursive: true, encoding: 'utf8', withFileTypes: false })
      .filter((f) => f.endsWith('.md'))
      .map((f) => dir + '/' + f),
  ),
]
if (!names.includes('qa-desenvolver') || !names.includes('qa-investigar'))
  throw new Error('Skill central ausente')
for (const file of [...files, ...docs]) {
  const path = resolve(root, file)
  const text = readFileSync(path, 'utf8').replaceAll('\r', '')
  if (file.endsWith('/SKILL.md')) {
    const header = text.match(/^---\n([\s\S]+?)\n---\n([\s\S]*)$/)
    const name = header?.[1]?.match(/^name: (qa-[a-z0-9-]+)$/m)?.[1]
    if (
      !header?.[1] ||
      name !== file.split('/')[1] ||
      !/^description: \S.+/m.test(header[1]) ||
      !header[2]?.trim()
    )
      throw new Error('Nome, descrição simples ou conteúdo inválido em ' + file)
  }
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (!link || /^(?:https?:|#|mailto:)/.test(link)) continue
    if (!existsSync(resolve(dirname(path), link.split('#')[0]!)))
      throw new Error(file + ' aponta para ' + link)
  }
}
buildObservatory(root)
console.log(names.length + ' skills verificadas e links locais da governança conferidos.')
