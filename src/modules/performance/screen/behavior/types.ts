import type { DiferencaDeTela } from '../../../../contracts/screen-compare.js'
import type { ScreenEnvironment } from '../environment.js'
import type { MeasureScript, Step } from '../script.js'

export type Janela = DiferencaDeTela['janela']

/** What one version needs to be read; the version itself must already be up. */
export interface ReadInput {
  environment: ScreenEnvironment
  /** Address of the local backend, when it is a separate one. */
  api?: string | undefined
  script: MeasureScript
  /** Login steps with the variables already replaced. */
  steps: Step[]
  /** Values that must never be written. */
  secrets: string[]
  timeoutMs?: number
}

/** What was seen in one situation in one window. Texts are already masked. */
export interface SituationReading {
  situacao: string
  janela: Janela
  /** Title, address, accessibility tree, form controls and images, one item per line. */
  estrutura: string[]
  /** Visible text, which the accessibility tree may miss. */
  texto: string[]
  console: string[]
  falhas_de_rede: string[]
  /** Data calls "METHOD /path?sorted=query", in the order they started. */
  chamadas: string[]
  simultaneas: number
  /** Requests that bring data into a page already open; absent when it was not watched. */
  chamadas_de_dados?: number
  foco: string
  downloads: string[]
  /** Steps or expected elements that did not work. */
  falhas: string[]
  /** What a person should know about how this situation was read. */
  avisos?: string[]
  print: Buffer
}

export interface ScreenReading {
  situacoes: SituationReading[]
}
