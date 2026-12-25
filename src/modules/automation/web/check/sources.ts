import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'

import type { Plan, PlanSource } from '../plan.js'
import { alert, blocker, type Issue } from './model.js'

const TEXT_SOURCES = new Set(['.md', '.markdown', '.txt', '.rst', '.adoc', '.eml', '.csv'])
const MANIFESTS =
  /^(?:package\.json|pom\.xml|build\.gradle(?:\.kts)?|.+\.csproj|.+\.sln|requirements\.txt|pyproject\.toml|composer\.json|Gemfile|go\.mod|Cargo\.toml)$/
const FROM_SCREEN = 'Isto é o que a tela FAZ hoje'
const MIN_QUOTE = 12
/** Written by the kit or from what was observed: they describe the suite, not the product rule. */
const OWN_NOTES = new Set(['docs/sistema.md', 'docs/regras.md', 'README.md', 'AGENTS.md'])

/** Plain words of a text: markup, list markers and line breaks do not change a quotation. */
function normalizeQuote(text: string) {
  return text
    .normalize('NFC')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/[*_`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A folder between the source and the suite that holds a manifest is a product, not a document. */
function insideProduct(suite: string, file: string) {
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    const toSuite = relative(folder, suite)
    // An absolute result means another drive on Windows: still outside the suite.
    if (!toSuite.startsWith('..') && !isAbsolute(toSuite)) return false
    if (readdirSync(folder).some((name) => MANIFESTS.test(name))) return true
    if (folder === dirname(folder)) return false
  }
}

function looksObserved(text: string) {
  const start = text.trimStart()
  if (text.includes(FROM_SCREEN) || /^<(?:!doctype|html|div|body|\?xml)/i.test(start)) return true
  if (!start.startsWith('{') && !start.startsWith('[')) return false
  try {
    JSON.parse(start)
    return true
  } catch {
    return false
  }
}

function refusal(suite: string, file: string, source: PlanSource) {
  if (!TEXT_SOURCES.has(extname(file).toLowerCase()) || /\.(?:spec|test)\./i.test(file))
    return 'A fonte precisa ser um documento de texto (.md ou .txt). Código, HTML, teste, captura e resposta de API nunca são regra.'
  if (!existsSync(file) || !statSync(file).isFile())
    return `O arquivo não existe: ${source.arquivo}. Use um caminho relativo à pasta da suíte.`
  if (OWN_NOTES.has(relative(suite, file).replaceAll('\\', '/')))
    return 'Este arquivo descreve a suíte ou o que foi observado. Cite o documento original da regra.'
  if (insideProduct(suite, file))
    return 'A fonte está dentro do produto. Guarde o documento, chamado, pedido ou resposta fora dele.'
  if (looksObserved(readFileSync(file, 'utf8')))
    return 'O conteúdo é HTML, resposta de API ou mapa de tela. Isso mostra o que o sistema faz, não a regra.'
  return undefined
}

function quoteIssue(rule: Plan['regras'][number], text: string) {
  const quote = normalizeQuote(rule.trecho)
  if (quote.length >= MIN_QUOTE && normalizeQuote(text).includes(quote)) return undefined
  return blocker(
    'trecho-ausente',
    rule.id,
    quote.length < MIN_QUOTE
      ? `O trecho precisa de ao menos ${MIN_QUOTE} caracteres copiados da fonte.`
      : 'O trecho não está no arquivo da fonte. Copie literalmente; se a regra não está lá, registre uma pergunta.',
  )
}

/** Running sentences of a document. Lists, titles and tables have no sentence to complete. */
function sentences(text: string) {
  return text
    .split(/\r?\n\s*\r?\n/)
    .filter((block) => !/^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|\||```)/m.test(block))
    .flatMap((block) => normalizeQuote(block).split(/(?<=[\p{L}\d][.!?])\s+(?=\p{Lu})/u))
}

/** A quotation cut in the middle may hide that the sentence says something else. */
function cutIssue(rule: Plan['regras'][number], text: string) {
  const bare = (value: string) => normalizeQuote(value).replace(/[.;,:]+$/, '')
  const quote = bare(rule.trecho)
  const whole = sentences(text).find((sentence) => sentence.includes(quote))
  if (!whole || bare(whole) === quote) return undefined
  return alert(
    'trecho-cortado',
    rule.id,
    `Copie a frase inteira e confira se ela ainda decide os casos desta regra: "${whole}"`,
  )
}

const QUESTIONS = 'docs/perguntas-e-respostas.md'

/** An open question is also written where the people who can answer it will look. */
function questionIssues(suite: string, { perguntas }: Plan) {
  const file = join(suite, QUESTIONS)
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const written = new Set(text.split(/[^\p{L}\p{N}_-]+/u))
  return perguntas
    .filter(({ id }) => !written.has(id))
    .map(({ id }) =>
      blocker(
        'pergunta-sem-registro',
        id,
        `Escreva a pergunta em ${QUESTIONS}, com exemplo e recomendação, usando o mesmo ID.`,
      ),
    )
}

/** Every rule must quote, word for word, a document that is neither code nor the screen. */
export function checkSources(suite: string, plan: Plan): Issue[] {
  const issues: Issue[] = questionIssues(suite, plan)
  const texts = new Map<string, string | undefined>()
  for (const source of plan.fontes) {
    const file = resolve(join(suite, '.'), source.arquivo)
    const problem = refusal(suite, file, source)
    if (problem) issues.push(blocker('fonte-e-codigo', source.id, problem))
    texts.set(source.id, problem ? undefined : readFileSync(file, 'utf8'))
  }
  for (const rule of plan.regras) {
    if (!texts.has(rule.fonte))
      issues.push(
        blocker('fonte-inexistente', rule.id, `Declare a fonte ${rule.fonte} em "fontes".`),
      )
    const text = texts.get(rule.fonte)
    const issue = text === undefined ? undefined : (quoteIssue(rule, text) ?? cutIssue(rule, text))
    if (issue) issues.push(issue)
  }
  return issues
}
