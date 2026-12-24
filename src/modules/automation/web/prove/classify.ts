import { isRecord } from '../../../../contracts/record.js'
import type { TestResult } from './runner.js'

/** What the suite mechanism says it did to one test. */
export interface Application {
  aplicada: boolean
  recusada: boolean
  falhaDoMecanismo?: string
}

/** Accept a record written by the suite mechanism. */
export function isApplication(value: unknown): value is Application {
  return isRecord(value) && typeof value.aplicada === 'boolean'
}

export interface Outcome {
  verdict: 'acusada' | 'sobreviveu' | 'inconclusiva'
  detail?: string
}

const ASSERTION = /expect\(|TimeoutError|Test timeout of|Timeout \d+ms exceeded/
const INFRASTRUCTURE =
  /ECONNREFUSED|ERR_CONNECTION|browser has been closed|Executable doesn't exist|Falha na limpeza/
const CLEANUP = /Falha na limpeza/

const inconclusive = (detail: string): Outcome => ({ verdict: 'inconclusiva', detail })

function unapplied(application: Application | undefined) {
  if (!application) return 'sem registro do mecanismo'
  if (application.falhaDoMecanismo) return 'falha do mecanismo: ' + application.falhaDoMecanismo
  if (!application.aplicada) return 'a chamada sabotada não aconteceu'
  return application.recusada ? 'o servidor recusou o valor alterado' : undefined
}

/** Only an assertion or a wait of the test itself counts as detection. */
export function classify(
  result: TestResult | undefined,
  application: Application | undefined,
): Outcome {
  const problem = unapplied(application)
  if (problem) return inconclusive(problem)
  if (!result) return inconclusive('o teste não rodou')
  if (result.passed) return { verdict: 'sobreviveu' }
  const failure = result.errors.find(
    (error) => ASSERTION.test(error) && !INFRASTRUCTURE.test(error),
  )
  if (failure) return { verdict: 'acusada' }
  if (result.errors.every((error) => CLEANUP.test(error))) return { verdict: 'sobreviveu' }
  return inconclusive('erro fora das asserções: ' + (result.errors[0]?.split('\n')[0] ?? ''))
}
