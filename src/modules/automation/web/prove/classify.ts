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

/** `sem-efeito`: the altered value was refused or the test itself answers that call. */
export interface Outcome {
  verdict: 'acusada' | 'sobreviveu' | 'sem-efeito' | 'inconclusiva'
  detail?: string
}

const INFRASTRUCTURE =
  /ECONNREFUSED|ERR_CONNECTION|browser has been closed|Executable doesn't exist|Falha na limpeza/
const CLEANUP = /Falha na limpeza/

const inconclusive = (detail: string): Outcome => ({ verdict: 'inconclusiva', detail })

function unapplied(application: Application | undefined): Outcome | undefined {
  if (!application) return inconclusive('sem registro do mecanismo')
  if (application.falhaDoMecanismo)
    return inconclusive('falha do mecanismo: ' + application.falhaDoMecanismo)
  if (!application.aplicada)
    return { verdict: 'sem-efeito', detail: 'a chamada sabotada não aconteceu' }
  if (application.recusada)
    return { verdict: 'sem-efeito', detail: 'o servidor recusou o valor alterado' }
  return undefined
}

/**
 * The control batch has already shown that the test passes under the same conditions, so any
 * failure of the test after the sabotage is detection, even one raised by its own support code.
 */
export function classify(
  result: TestResult | undefined,
  application: Application | undefined,
): Outcome {
  const problem = unapplied(application)
  if (problem) return problem
  if (!result) return inconclusive('o teste não rodou')
  if (result.passed) return { verdict: 'sobreviveu' }
  if (result.errors.some((error) => !INFRASTRUCTURE.test(error))) return { verdict: 'acusada' }
  if (result.errors.every((error) => CLEANUP.test(error))) return { verdict: 'sobreviveu' }
  return inconclusive('erro do ambiente: ' + (result.errors[0]?.split('\n')[0] ?? ''))
}
