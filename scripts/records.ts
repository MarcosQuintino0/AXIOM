/**
 * Records that every delivery may create: pending changes, decisions, experiments and lessons.
 * Each one is a file of its own, named after its date and subject, so two branches never edit
 * the same line or take the same number.
 */
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import { requireThat as check } from '../src/core/shared/assertions.js'
import { catalog } from './engineering/lessons.js'

const changes = 'mudancas'
const dated = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/
/** Numbered names are history. The limits leave room for the branches open when dates began. */
export const recordFolders = [
  { folder: 'docs/arquitetura/decisoes', numbered: /^(\d{4})-[a-z0-9-]+\.md$/, last: 80 },
  { folder: 'evals/experiments', numbered: /^EXP-(\d{4})\.md$/, last: 75 },
  { folder: 'evals/aprendizados', numbered: /^APR-(\d{4})\.md$/, last: 65 },
]

function entries(root: string, folder: string) {
  const path = join(root, folder)
  if (!existsSync(path)) return []
  return readdirSync(path)
    .filter((name) => name !== 'README.md')
    .sort()
}

function read(root: string, file: string) {
  return readFileSync(join(root, file), 'utf8')
    .replace(/^\uFEFF/, '')
    .replaceAll('\r', '')
}

// Links are written as seen from the root, where the CHANGELOG lives.
function checkLinks(root: string, file: string, text: string) {
  for (const [, link = ''] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:/.test(link)) continue
    const target = posix.normalize(link.split('#')[0] ?? '')
    check(
      !target.startsWith(changes + '/') || target === changes + '/README.md',
      file + ': não aponte para outra mudança, ela será apagada: ' + link,
    )
    check(target !== '.' && existsSync(join(root, target)), file + ': link não encontrado: ' + link)
  }
}

function change(root: string, name: string) {
  const file = changes + '/' + name
  check(dated.test(name), file + ': use o nome AAAA-MM-DD-assunto.md')
  const text = read(root, file).trim()
  check(
    text && !/\n\s*\n/.test(text) && !/^([#>|]|[-*] )/m.test(text),
    file + ': escreva um só parágrafo, sem título nem marcador de lista',
  )
  check(
    /\bImpacto (MAJOR|MINOR|PATCH)\b/.test(text),
    file + ': informe Impacto MAJOR, MINOR ou PATCH',
  )
  checkLinks(root, file, text)
  return { file, text: text.replace(/\s*\n\s*/g, ' ') }
}

// An absent folder means there is nothing to publish.
function readChanges(root: string) {
  return entries(root, changes).map((name) => change(root, name))
}

function checkRecord(root: string, rule: (typeof recordFolders)[number], name: string) {
  const file = rule.folder + '/' + name
  if (dated.test(name)) {
    const index = rule.folder + '/README.md'
    check(
      !existsSync(join(root, index)) || !read(root, index).includes('](' + name + ')'),
      file + ': não liste no índice, a pasta é o índice',
    )
  } else {
    const number = rule.numbered.exec(name)?.[1]
    check(number && Number(number) <= rule.last, file + ': use o nome AAAA-MM-DD-assunto.md')
  }
  check(/^# \S/.test(read(root, file)), file + ': falta o título')
}

/** Fail on the first invalid record. */
export function checkRecords(root: string) {
  const pending = readChanges(root)
  for (const rule of recordFolders)
    for (const name of entries(root, rule.folder)) checkRecord(root, rule, name)
  if (existsSync(join(root, 'evals/aprendizados'))) catalog(root)
  return pending.length
}

/** Move pending changes to the top of the open CHANGELOG section, newest first. */
export function gatherChanges(root: string) {
  const pending = readChanges(root)
  if (!pending.length) return 0
  const lines = read(root, 'CHANGELOG.md').split('\n')
  const section = lines.findIndex((line) => line.startsWith('## '))
  check(
    /em desenvolvimento/i.test(lines[section] ?? ''),
    'CHANGELOG.md: a primeira seção precisa ser a que está em desenvolvimento',
  )
  let next = section + 1
  while (lines[next] === '') next++
  const bullets = pending.map(({ text }) => '- ' + text).reverse()
  // Keep one list: a blank line only separates the items from something that is not an item.
  if (!lines[next]?.startsWith('- ')) bullets.push('')
  lines.splice(section + 1, next - section - 1, '', ...bullets)
  writeFileSync(join(root, 'CHANGELOG.md'), lines.join('\n'))
  for (const { file } of pending) unlinkSync(join(root, file))
  return pending.length
}
