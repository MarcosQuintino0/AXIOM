import { type JavaFile, type JavaMethod, methodAt } from './java.js'

export interface Signal {
  tipo: string
  arquivo: string
  linha: number
  trecho: string
  explicacao: string
  /** Deliberate protections are reported so nobody "optimizes" them away. */
  proposital: boolean
  peso: number
}

interface Rule {
  tipo: string
  pattern: RegExp
  explicacao: string
  peso: number
  proposital?: boolean
}

const LINE_RULES: readonly Rule[] = [
  {
    tipo: 'like-inicio',
    pattern: /like\s+(?:concat\(\s*)?'%|["']%["']\s*\+|concat\(\s*'%'/i,
    explicacao: 'LIKE com % no início não usa um índice comum',
    peso: 2,
  },
  {
    tipo: 'colecao-carregada-por-item',
    pattern: /(?:forEach|map)\s*\(.*\.get\w+\(\)\.size\(\)|Hibernate\.initialize/,
    explicacao: 'coleção carregada item a item: uma consulta por item (possível N+1)',
    peso: 3,
  },
  {
    tipo: 'eager',
    pattern: /FetchType\.EAGER/,
    explicacao: 'relacionamento EAGER é carregado mesmo quando não é usado',
    peso: 2,
  },
  {
    tipo: 'arquivo-em-memoria',
    pattern: /\.readAllBytes\(|getBytes\(\)\s*;\s*\/\/\s*file|file\.getBytes\(/,
    explicacao: 'arquivo inteiro carregado na memória',
    peso: 2,
  },
  {
    tipo: 'findall-sem-paginacao',
    pattern: /\.findAll\(\s*\)/,
    explicacao: 'findAll sem paginação traz a tabela inteira',
    peso: 2,
  },
  {
    tipo: 'lock-pessimista',
    pattern: /PESSIMISTIC_|for\s+update/i,
    explicacao: 'trava de linha proposital: protege a regra de negócio e não deve ser removida',
    peso: 0,
    proposital: true,
  },
  {
    tipo: 'bcrypt',
    pattern: /BCrypt|[Ee]ncoder\.matches\(/,
    explicacao:
      'BCrypt é lento de propósito, por segurança: não deve ser removido nem enfraquecido',
    peso: 0,
    proposital: true,
  },
]

/** Calls on fields whose type is a repository, plus the usual repository names. */
function repositoryPattern(file: JavaFile): RegExp {
  const names = [...file.fields]
    .filter(([, type]) => /(?:Repository|Repo|EntityManager)$/.test(type))
    .map(([name]) => name)
  const fields = names.length ? `|\\b(?:${names.join('|')})\\s*\\.\\s*\\w+\\s*\\(` : ''
  return new RegExp(`\\b\\w*(?:[Rr]epository|Repo)\\s*\\.\\s*\\w+\\s*\\(${fields}`)
}
const ITERATION = /\.(?:map|forEach|flatMap|stream)\s*\(|\bfor\s*\(/
const EXTERNAL = /\b(?:restTemplate|webClient|restClient|httpClient|feign\w*)\s*\./i

function signal(file: JavaFile, line: number, rule: Rule): Signal {
  return {
    tipo: rule.tipo,
    arquivo: file.path,
    linha: line,
    trecho: (file.lines[line - 1] ?? '').trim().slice(0, 160),
    explicacao: rule.explicacao,
    proposital: rule.proposital === true,
    peso: rule.peso,
  }
}

const body = (file: JavaFile, method: JavaMethod) => file.code.slice(method.line, method.end)

/** Methods of the same class that reach a repository. */
function repositoryMethods(file: JavaFile, repository: RegExp): Set<string> {
  return new Set(
    file.methods
      .filter((method) => body(file, method).some((text) => repository.test(text)))
      .map((method) => method.name),
  )
}

/** Lines that belong to a loop or lambda: the opening line and what is inside its brackets. */
function iterationRange(code: readonly string[], start: number): number {
  let depth = 0
  for (let index = start; index < Math.min(code.length, start + 40); index++) {
    for (const char of code[index] ?? '') {
      if (char === '(' || char === '{') depth++
      else if (char === ')' || char === '}') depth--
    }
    if (depth <= 0 && /[;}]\s*$/.test(code[index] ?? '')) return index
  }
  return start
}

function queryInLoop(file: JavaFile): Signal[] {
  const repository = repositoryPattern(file)
  const reaching = repositoryMethods(file, repository)
  const calls = [...reaching].join('|')
  const indirect = calls
    ? new RegExp(`(?:::(?:${calls})\\b|(?<![.\\w])(?:${calls})\\s*\\()`)
    : undefined
  const rule = {
    tipo: 'consulta-em-loop',
    pattern: repository,
    explicacao: 'consulta ao repositório repetida para cada item (possível N+1)',
    peso: 3,
  }
  const found: Signal[] = []
  for (const [index, text] of file.code.entries()) {
    if (!ITERATION.test(text)) continue
    const end = iterationRange(file.code, index)
    for (let line = index; line <= end; line++) {
      const current = file.code[line] ?? ''
      // The first line may hold the query that produces the collection, before the loop call.
      const inner = line === index ? current.slice(current.search(ITERATION)) : current
      if (repository.test(inner) || indirect?.test(inner)) found.push(signal(file, line + 1, rule))
    }
  }
  return found
}

/** A collection loaded with findAll and walked afterwards, touching related objects. */
function loopAfterFindAll(file: JavaFile): Signal[] {
  const rule = {
    tipo: 'colecao-apos-findall',
    pattern: /findAll/,
    explicacao: 'coleção de findAll percorrida: cada item pode disparar outra consulta',
    peso: 3,
  }
  return file.methods.flatMap((method) => {
    const lines = body(file, method)
    const loaded = lines.findIndex((text) => /\.findAll\w*\(/.test(text))
    if (loaded < 0) return []
    const rest = lines.slice(loaded).join('\n')
    const walks = ITERATION.test(rest) && /::\w+|\.get\w+\(\)/.test(rest)
    return walks ? [signal(file, method.line + loaded + 1, rule)] : []
  })
}

function externalInTransaction(file: JavaFile): Signal[] {
  const rule = {
    tipo: 'chamada-externa-em-transacao',
    pattern: EXTERNAL,
    explicacao: 'chamada externa dentro de transação segura a conexão do banco',
    peso: 3,
  }
  return file.methods
    .filter((method) => method.annotations.includes('@Transactional'))
    .flatMap((method) =>
      body(file, method).flatMap((text, offset) =>
        EXTERNAL.test(text) ? [signal(file, method.line + offset + 1, rule)] : [],
      ),
    )
}

function lineSignals(file: JavaFile): Signal[] {
  return file.lines.flatMap((text, index) => {
    if (/^\s*(?:import|\/\/|\*|\/\*)/.test(text)) return []
    return LINE_RULES.filter((rule) => rule.pattern.test(text)).map((rule) =>
      signal(file, index + 1, rule),
    )
  })
}

/** All clues of one file, one per type and line. A clue is a lead to measure, not a finding. */
export function signalsOf(file: JavaFile): Signal[] {
  const all = [
    ...lineSignals(file),
    ...queryInLoop(file),
    ...loopAfterFindAll(file),
    ...externalInTransaction(file),
  ]
  const unique = new Map(all.map((item) => [`${item.tipo}:${item.linha}`, item]))
  return [...unique.values()].sort((a, b) => a.linha - b.linha)
}

/** Name of the method that holds the clue, used to link it to routes. */
export function signalMethod(file: JavaFile, item: Signal): string | undefined {
  return methodAt(file, item.linha)?.name
}
