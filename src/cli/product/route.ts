/** Leitura de contexto que a rota pede antes de agir. */
type RouteContext = 'plan' | 'investigate'

/** Encadeamento de skills inferido de um pedido em linguagem natural. */
export interface RequestRoute {
  skills: string[]
  context: RouteContext[]
  impact: boolean
  execute: boolean
  clarify: boolean
  /** Explicit read-only resume request. Never restarts tests. */
  resume?: true
}

type Run = 'explicit' | 'never'

interface Intent {
  skill: string
  context: RouteContext
  run: Run
  cues: readonly RegExp[]
}

const DEFECT = '(bugs?|defeitos?|falhas?|erros?|problemas?)'
const CHANGE = '(merge|pr|pull request|diff|commits?|branch|alteracao|alteracoes|mudancas?)'
// Require a direct search request. A plan "para procurar regressões" stays a plan.
const SEARCH_VERB =
  '(procur(a|e|ar|em)|busc(a|ar)|busqu(e|em)|encontr(a|e|ar|em)|ach(a|e|ar|em)|cac(a|e|ar|em)|identific(a|ar)|identifiqu(e|em))'
const REGRESSION_SEARCH = new RegExp(
  String.raw`^\s*((por favor|pode|quero que|tambem|depois)\s+)?${SEARCH_VERB}\s+` +
    String.raw`(por\s+)?((as?|umas?)\s+)?(possive(l|is)\s+)?regress(ao|oes)\b`,
)

const AUTHOR =
  '((ger|implement|cri|ajust|ampli|melhor|atualiz|adicion|alter|modific)(a|e|ar|em)|inclu(a|ir|am)|(escrev|desenvolv)(a|e|er|am)|corr(ija|ige|igir|ijam)|fac(a|am)|fazer)'
const TEST_QUALIFIERS = String.raw`((os?|as?|um|uns|umas?|nov[oa]s?|mais|meus?|ess[ea]s?|est[ea]s?|\d+) ){0,3}`
const AUTOMATED_TEST = String.raw`testes? (de (api|tela|interface) )?automatizados?\b`
const AUTOMATED = String.raw`((suites? de )?${AUTOMATED_TEST}|suites? automatizadas?\b)`

const INTENTS: readonly Intent[] = [
  {
    skill: 'qa-impacto',
    context: 'plan',
    run: 'never',
    cues: [
      /\bimpact\w*/,
      /\b(o que|onde|quem|quais) (\w+ ){0,2}afeta\w*/,
      /\befeitos? colatera\w*/,
      /\briscos? de regress\w*/,
      new RegExp(`\\b(avali|analis|revis|estud|olh)\\w* (\\w+ ){0,2}${CHANGE}\\b`),
    ],
  },
  {
    skill: 'qa-planejar',
    context: 'plan',
    run: 'never',
    cues: [
      /\bplanej\w*/,
      /\bplanos?\b/,
      /\b(cenarios?|casos?|roteiros?|estrategias?) de testes?\b/,
      /\b(analis|estud|examin)\w* (\w+ ){0,2}(chamados?|tickets?|historias?|requisitos?)\b/,
    ],
  },
  {
    skill: 'qa-investigar',
    context: 'investigate',
    run: 'explicit',
    cues: [
      /\binvestig\w*/,
      /\breproduz\w*/,
      REGRESSION_SEARCH,
      new RegExp(
        `\\b(procur(e|ar|em)|busc(a|ar)|busqu(e|em)|encontr(e|ar|em)|ache|achar|cac(a|e|ar)|analis(e|ar)|examin(e|ar)) (\\w+ ){0,2}${DEFECT}\\b`,
      ),
    ],
  },
  {
    skill: 'qa-comparar',
    context: 'investigate',
    run: 'explicit',
    cues: [/\bcompar\w*/, /\bdiferencas? entre\b/],
  },
  {
    skill: 'qa-retestar',
    context: 'investigate',
    run: 'explicit',
    cues: [/\bretest\w*/, /\b(valid|confir|verifi|verifiqu)\w* (\w+ ){0,2}correc\w*/],
  },
  {
    skill: 'qa-regressao',
    context: 'investigate',
    run: 'explicit',
    cues: [
      new RegExp(
        String.raw`\b(rod|execut|dispar)(a|e|em|ar|ando) (\w+ ){0,3}(regress\w*|suites?|${AUTOMATED_TEST})\b`,
      ),
    ],
  },
  {
    skill: 'qa-automatizar',
    context: 'plan',
    run: 'explicit',
    // "Automatizados" describes existing tests. Only an authoring request adds this step.
    cues: [
      /\bautomatiz(?!ad[oa]s?\b)\w*/,
      new RegExp(String.raw`\b${AUTHOR} ${TEST_QUALIFIERS}${AUTOMATED}`),
    ],
  },
  {
    skill: 'qa-revisar',
    context: 'investigate',
    run: 'never',
    cues: [
      new RegExp(
        `\\b(revis|revej|reavali)\\w* (\\w+ ){0,2}(achados?|evidencias?|resultados?|${DEFECT})\\b`,
      ),
      /\bsegunda opiniao\b/,
    ],
  },
]

const RUN = [/\b(execut|rod|dispar)(a|e|ar|em|ando)\b/] as const
// After "e", "executa" can just describe what a service does.
const COLLOQUIAL_RUN = /^\s*(por favor\s+)?(executa|roda|dispara)\b/
const DIRECT_RUN =
  /^\s*((por favor|quero que|agora|tambem|depois|entao|em seguida|por fim)\s+)?((execut|rod|dispar)(e|em)|(pode|e para) (execut|rod|dispar)ar)\b/
const RESUME: readonly RegExp[] = [
  /\b(retom|prossig|reabr)\w* (\w+ ){0,2}(missao|investigacao|sessao|execucao|testes?)\b/,
  /\bcontinu(e|ar|em|ando) (\w+ ){0,2}(missao|investigacao|sessao|execucao|testes?)\b/,
]
const NEGATION = /\b(nao|nem|sem|nunca|jamais|evite|evitar)\b/
const REPORTED =
  /\b(fala|falam|menciona\w*|cita|citam|diz|dizem|descreve\w*|relata\w*|reclama\w*)\b/
const ANALYSIS_ONLY =
  /\b(so|apenas|somente) (para )?(analis|avali|olh|vej|estud|le[ri]|leia|revis|planej|leitura)\w*/
const LABEL = /^(pedido|tarefa|solicitacao|instrucao|instrucoes|objetivo|missao)$/
const CLAUSE = /[,;.!?\n]+|\s(?:e|mas|depois|ent[aã]o|por[eé]m|tamb[eé]m)\s|(?=\bsem\b)/

const GENERIC_RESUME = /^(retome|retomar|continue|continuar) a investigacao ?[.,;!?]*$/

/** True only when the whole request asks to resume the investigation and names nothing else. */
export function isGenericResume(request: string): boolean {
  return GENERIC_RESUME.test(plain(request).toLowerCase().trim())
}

interface Scan {
  skills: Set<string>
  runAsked: boolean
  runDenied: boolean
  analysisOnly: boolean
  resume: boolean
}

function plain(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function polarity(clause: string, cues: readonly RegExp[]): 'none' | 'yes' | 'no' {
  const at = cues.map((cue) => cue.exec(clause)?.index ?? -1).filter((index) => index >= 0)
  if (at.length === 0) return 'none'
  const before = clause.slice(0, Math.min(...at))
  if (REPORTED.test(before)) return 'none'
  return NEGATION.test(before) ? 'no' : 'yes'
}

function hasCue(text: string): boolean {
  const clause = plain(text)
  return [...INTENTS.map((intent) => intent.cues), RUN].some(
    (cues) => polarity(clause, cues) === 'yes',
  )
}

function instructionLine(line: string): string {
  if (/^\s*>/.test(line)) return ''
  const field = /^\s*([^:]+):(?!\/\/)(.*)$/.exec(line)
  if (!field) return line
  const key = (field[1] ?? '').trim()
  if (LABEL.test(plain(key))) return field[2] ?? ''
  return hasCue(key) ? key : ''
}

function instructionText(request: string): string {
  return request
    .toLowerCase()
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"]*"|“[^”]*”|‘[^’]*’|«[^»]*»/g, ' ')
    .replace(/(^|\s)'[^'\n]*'/g, ' ')
    .replace(/\bn[aã]o (esque[cç]a|esquecer|deixe|deixar) de\b/g, ' ')
    .split(/\r?\n/)
    .map(instructionLine)
    .join('\n')
}

// A plan or a description can extend across clauses ("planeje preparar e executar").
const DESCRIPTIVE =
  /\b((planej|analis|avali|investig|revis|estud|expliqu|descrev)\w*|planos?|como|quando|antes|apos|para|ao)\b/

function scanClause(clause: string, scan: Scan, allowRunRequest: boolean): void {
  for (const intent of INTENTS) {
    if (!allowRunRequest && intent.skill === 'qa-regressao') continue
    if (polarity(clause, intent.cues) === 'yes') scan.skills.add(intent.skill)
  }
  const run = polarity(clause, RUN)
  if (run === 'yes' && allowRunRequest) scan.runAsked = true
  if (run === 'no') scan.runDenied = true
  if (ANALYSIS_ONLY.test(clause)) scan.analysisOnly = true
  if (polarity(clause, RESUME) === 'yes') scan.resume = true
}

function decide(scan: Scan): RequestRoute {
  // Default to investigation only without another intent.
  if (scan.resume && scan.skills.size === 0) scan.skills.add('qa-investigar')
  const chain = INTENTS.filter((intent) => scan.skills.has(intent.skill))
  const blocked = scan.analysisOnly || scan.runDenied
  const execute = !blocked && scan.runAsked && chain.some((intent) => intent.run === 'explicit')
  const contexts: RouteContext[] = ['plan', 'investigate']
  return {
    skills: chain.map((intent) => intent.skill),
    context: contexts.filter((context) => chain.some((intent) => intent.context === context)),
    impact: scan.skills.has('qa-impacto'),
    execute,
    clarify: chain.length === 0 || (scan.runAsked && (scan.runDenied || !execute)),
    ...(scan.resume ? { resume: true as const } : {}),
  }
}

/**
 * Infere, sem efeitos, o encadeamento de skills de um pedido em português.
 * Texto citado, blocos de código e campos de chamado não disparam intenções;
 * `execute` só indica intenção declarada e não concede autorização.
 */
export function routeRequest(request: string): RequestRoute {
  const scan: Scan = {
    skills: new Set(),
    runAsked: false,
    runDenied: false,
    analysisOnly: false,
    resume: false,
  }
  const clauses = instructionText(request).split(CLAUSE).map(plain)
  const regressionSearch = clauses.some((clause) => REGRESSION_SEARCH.test(clause))
  let requireOrder = regressionSearch
  for (const [index, clause] of clauses.entries()) {
    const at = clause.search(RUN[0])
    requireOrder ||= DESCRIPTIVE.test(at < 0 ? clause : clause.slice(0, at))
    const colloquial = /\b(executa|roda|dispara)\b/.test(clause)
    const direct = DIRECT_RUN.test(clause) || (index === 0 && COLLOQUIAL_RUN.test(clause))
    scanClause(clause, scan, direct || (!requireOrder && !colloquial))
  }
  return decide(scan)
}
