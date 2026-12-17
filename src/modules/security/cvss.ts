import type { Finding, Severity } from '../../contracts/security.js'

const WEIGHTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  UI: { N: 0.85, R: 0.62 },
  C: { H: 0.56, L: 0.22, N: 0 },
  I: { H: 0.56, L: 0.22, N: 0 },
  A: { H: 0.56, L: 0.22, N: 0 },
}
const PRIVILEGE_UNCHANGED: Readonly<Record<string, number>> = { N: 0.85, L: 0.62, H: 0.27 }
const PRIVILEGE_CHANGED: Readonly<Record<string, number>> = { N: 0.85, L: 0.68, H: 0.5 }
const METRICS = ['AV', 'AC', 'PR', 'UI', 'S', 'C', 'I', 'A']
const ORDER: readonly Severity[] = ['info', 'baixa', 'media', 'alta', 'critica']

/** CVSS 3.1 round-up: the smallest one-decimal number that is not below the input. */
function roundUp(value: number): number {
  const integer = Math.round(value * 100_000)
  return integer % 10_000 === 0 ? integer / 100_000 : (Math.floor(integer / 10_000) + 1) / 10
}

function parseVector(vector: string): Map<string, string> | undefined {
  const parts = vector.trim().split('/')
  if (parts[0] !== 'CVSS:3.1' && parts[0] !== 'CVSS:3.0') return undefined
  const values = new Map(
    parts.slice(1).map((part) => [part.split(':')[0] ?? '', part.split(':')[1] ?? ''] as const),
  )
  const valid = METRICS.every((name) => {
    const value = values.get(name)
    if (name === 'S') return value === 'U' || value === 'C'
    if (name === 'PR') return value !== undefined && value in PRIVILEGE_UNCHANGED
    return value !== undefined && value in (WEIGHTS[name] ?? {})
  })
  return valid ? values : undefined
}

/** Base score of a CVSS 3.1 vector, or undefined when the vector is malformed. */
export function cvssScore(vector: string): number | undefined {
  const values = parseVector(vector)
  if (!values) return undefined
  const get = (name: string) => WEIGHTS[name]?.[values.get(name) ?? ''] ?? 0
  const changed = values.get('S') === 'C'
  const table = changed ? PRIVILEGE_CHANGED : PRIVILEGE_UNCHANGED
  const privilege = table[values.get('PR') ?? 'H'] ?? 0
  const impactBase = 1 - (1 - get('C')) * (1 - get('I')) * (1 - get('A'))
  const impact = changed
    ? 7.52 * (impactBase - 0.029) - 3.25 * (impactBase - 0.02) ** 15
    : 6.42 * impactBase
  if (impact <= 0) return 0
  const exploit = 8.22 * get('AV') * get('AC') * privilege * get('UI')
  return roundUp(Math.min(changed ? 1.08 * (impact + exploit) : impact + exploit, 10))
}

/** Map a score to the report levels. */
export function severityOf(score: number): Severity {
  if (score >= 9) return 'critica'
  if (score >= 7) return 'alta'
  if (score >= 4) return 'media'
  return score > 0 ? 'baixa' : 'info'
}

/** Problems with the CVSS vector or with a severity that contradicts it without a reason. */
export function severityProblems(findings: readonly Finding[]): string[] {
  return findings.flatMap((finding) => {
    if (!finding.cvss_vetor) return []
    const score = cvssScore(finding.cvss_vetor)
    if (score === undefined)
      return [
        `${finding.id}: vetor CVSS 3.1 inválido (use CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H)`,
      ]
    const gap = Math.abs(ORDER.indexOf(finding.severidade) - ORDER.indexOf(severityOf(score)))
    if (gap <= 1 || finding.justificativa_gravidade) return []
    return [
      `${finding.id}: a gravidade ${finding.severidade} difere do CVSS (${score}, ${severityOf(score)}) em mais de um nível; explique em justificativa_gravidade ou ajuste o vetor`,
    ]
  })
}

const MEANING: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  AV: {
    N: 'pode ser feito pela internet ou pela rede',
    A: 'exige estar na mesma rede do sistema',
    L: 'exige acesso ao computador do sistema',
    P: 'exige acesso físico',
  },
  AC: { L: 'é simples de repetir', H: 'exige condições difíceis de obter' },
  PR: {
    N: 'não exige login',
    L: 'exige só uma conta comum',
    H: 'exige uma conta com privilégios altos',
  },
  UI: { N: 'não depende de nenhuma ação da vítima', R: 'depende de a vítima clicar ou abrir algo' },
  S: { C: 'alcança além da parte vulnerável (por exemplo, dados de outras empresas)' },
  C: { H: 'expõe dados confidenciais', L: 'expõe alguns dados' },
  I: { H: 'permite alterar dados livremente', L: 'permite alterar alguns dados' },
  A: { H: 'pode tirar o sistema do ar', L: 'pode deixar o sistema mais lento' },
}

/** Plain-Portuguese reasons behind a CVSS vector, in a fixed order. Empty for a malformed vector. */
export function explainVector(vector: string): string[] {
  const values = parseVector(vector)
  if (!values) return []
  return ['AV', 'AC', 'PR', 'UI', 'S', 'C', 'I', 'A'].flatMap((name) => {
    const text = MEANING[name]?.[values.get(name) ?? '']
    return text ? [text] : []
  })
}
