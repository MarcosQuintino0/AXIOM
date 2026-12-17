import MarkdownIt from 'markdown-it'
import ts from 'typescript'

import { digest } from '../../../core/shared/hash.js'
import type { Finding } from '../standards/model.js'
import { isRuleDocument } from './documents.js'
import { inputBytes, utf8 } from './files.js'
import { blocker, type CasePlan } from './model.js'

const MARKDOWN = new MarkdownIt({ html: true })

function* htmlAnchors(token: ReturnType<typeof MARKDOWN.parse>[number]) {
  const html =
    token.type === 'html_block'
      ? [token.content]
      : (token.children ?? [])
          .filter(({ type }) => type === 'html_inline')
          .map(({ content }) => content)
  for (const tag of html) {
    const [, , id] =
      /^\s*<a\s+id=(["'])([\p{L}\p{M}\p{N}_-]+)\1\s*>\s*(?:<\/a>\s*)?$/u.exec(tag) ?? []
    if (id) yield id
  }
}
function anchorNames(text: string) {
  const tokens = MARKDOWN.parse(text, {})
  const anchors = new Set<string>()
  for (const [index, token] of tokens.entries()) {
    if (token.type === 'heading_open') {
      const title = tokens[index + 1]?.children?.map((item) => item.content).join('') ?? ''
      const base = title
        .toLowerCase()
        .trim()
        .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-')
      let slug = base
      for (let suffix = 1; anchors.has(slug); suffix++) slug = base + '-' + suffix
      anchors.add(slug)
    }
    for (const id of htmlAnchors(token)) anchors.add(id)
  }
  return anchors
}

function headerReference(text: string) {
  const [, value] = /^(?:source|fonte|rule|regra)\s*:\s*(.+)$/i.exec(text) ?? []
  return value?.trim().replace(/^["'`]|["'`]$/g, '')
}

/** Extract the literal rule references from actual initial comments. */
export function headerReferences(source: ts.SourceFile) {
  let afterImports = 0
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isImportEqualsDeclaration(statement)) break
    afterImports = statement.end
  }
  const comments = [0, afterImports].flatMap(
    (offset) => ts.getLeadingCommentRanges(source.text, offset) ?? [],
  )
  return new Set(
    comments.flatMap(({ pos, end }) =>
      source.text
        .slice(pos, end)
        .split(/\r?\n/)
        .map((line) =>
          headerReference(line.replace(/^\s*(?:\/\/|\/\*+|\*+)\s*/, '').replace(/\s*\*\/$/, '')),
        ),
    ),
  )
}

function ruleAnchors(project: string, source: CasePlan['source'], notes: Finding[]) {
  try {
    const bytes = inputBytes(project, source.path)
    if (digest(bytes) !== source.sha256) {
      blocker(
        notes,
        'QA-19',
        {
          code: 'document-hash-mismatch',
          message: 'Normative document hash differs from the audit plan',
        },
        { file: source.path },
      )
    }
    return anchorNames(utf8(bytes))
  } catch (error) {
    if (!(error instanceof Error)) throw error
    blocker(
      notes,
      'QA-22',
      { code: 'invalid-rule-source', message: 'Unable to read the independent Markdown source' },
      { file: source.path },
    )
    return undefined
  }
}
/** Match a planned rule anchor to a real Markdown document and the linked spec's header. */
export function checkRuleSources(
  project: string,
  cases: CasePlan[],
  headers: Map<string, Set<string | undefined>>,
  notes: Finding[],
) {
  const cache = new Map<string, Set<string> | undefined>()
  for (const { spec, source } of cases) {
    const ref = source.path + '#' + source.anchor
    if (!headers.get(spec)?.has(ref)) {
      blocker(
        notes,
        'QA-22',
        {
          code: 'unlinked-rule-source',
          message: 'The spec header does not link to the planned rule source',
        },
        { file: spec },
      )
    }
    if (!isRuleDocument(source.path)) continue
    const key = source.path + '#' + source.sha256
    if (!cache.has(key)) cache.set(key, ruleAnchors(project, source, notes))
    const anchors = cache.get(key)
    if (anchors && !anchors.has(source.anchor)) {
      blocker(
        notes,
        'QA-22',
        {
          code: 'invalid-rule-source',
          message: 'The independent Markdown source lacks the declared anchor',
        },
        { file: source.path },
      )
    }
  }
}
