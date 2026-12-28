/** Update of the map with a real agent. It only starts when the person asks for it. */
import { isRecord } from '../../../contracts/record.js'
import type { AdvisorClient } from '../advisor.js'
import { AgentFailure, createClaudeAgent } from '../claude-agent.js'
import { createCodexAgent } from '../codex-agent.js'
import { Refusal } from '../missions/model.js'
import { type Applied, applyAnswer, questionFor, unanalysed } from './analysis.js'
import type { Material } from './derive.js'
import type { Coverage } from './engine.js'
import type { MergeResult } from './merge.js'
import type { CoverageMap } from './model.js'
import { SourceFailure } from './sources.js'

const clientNames: Record<AdvisorClient, string> = { claude: 'Claude', codex: 'Codex' }
const makers = { claude: createClaudeAgent, codex: createCodexAgent }

const texts = {
  off: 'A IA está desligada neste computador. Você pode atualizar sem IA.',
  running: 'O mapa já está sendo atualizado.',
  answer: 'O agente respondeu fora do formato combinado. O mapa anterior foi preservado.',
  unknown: 'A atualização falhou. O mapa anterior foi preservado.',
  cancelled: 'A atualização foi cancelada. O mapa anterior foi preservado.',
}

/** What the person reads while it runs, in order. */
export const updateSteps = [
  'Lendo as diferenças nas fontes selecionadas',
  'Conferindo as regras e os casos relacionados',
  'Atualizando o mapa e registrando o resultado',
]

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

function impactOf(merged: MergeResult, applied: Applied | undefined, waiting: number) {
  const done = applied ?? { cases: 0, questions: 0, places: 0, links: 0, refused: 0 }
  const parts = [
    done.cases && plural(done.cases, 'caso sugerido pela IA', 'casos sugeridos pela IA'),
    done.questions && plural(done.questions, 'dúvida nova', 'dúvidas novas'),
    done.places &&
      plural(done.places, 'tela sugerida para conferir', 'telas sugeridas para conferir'),
    done.links && plural(done.links, 'teste para conferir', 'testes para conferir'),
    merged.decisions.length &&
      plural(merged.decisions.length, 'decisão pendente', 'decisões pendentes'),
    merged.removed && plural(merged.removed, 'item retirado', 'itens retirados'),
    done.refused &&
      plural(done.refused, 'sugestão sem prova descartada', 'sugestões sem prova descartadas'),
    waiting &&
      plural(waiting, 'fonte ficou', 'fontes ficaram') + ' fora por tamanho, sem leitura da IA',
  ].filter(Boolean)
  return parts.length ? parts.join(', ') + '.' : 'Os casos continuam os mesmos.'
}

const parts = ['cases', 'questions', 'links', 'findings']
/** Whether the answer has every agreed list. An incomplete one is never applied in part. */
const isAnswer = (answer: unknown) =>
  isRecord(answer) && parts.every((name) => Array.isArray(answer[name]))

export class UpdateJob {
  private controller: AbortController | undefined
  private task: Promise<void> | undefined

  constructor(private readonly owner: Coverage) {}

  get running() {
    return !!this.controller
  }

  /** Start in the background. The page follows it, and leaving the page does not stop it. */
  start(client: AdvisorClient) {
    if (!this.owner.allowed) throw new Refusal(texts.off)
    if (this.running) throw new Refusal(texts.running)
    this.owner.requireIdle()
    const map = this.owner.need()
    const controller = new AbortController()
    this.controller = controller
    map.update = {
      ...{ started: new Date().toISOString(), client, step: 0, status: 'running', problem: '' },
      sources: this.owner.check.changes.map((change) => change.title).slice(0, 20),
    }
    this.owner.save()
    this.task = this.run(client, controller.signal)
      .catch((error: unknown) => this.fail(error, controller.signal.aborted))
      .finally(() => {
        this.controller = undefined
        this.owner.recheck()
      })
  }

  private step(step: number) {
    const map = this.owner.need()
    if (map.update) map.update = { ...map.update, step }
    this.owner.save()
  }

  private fail(error: unknown, cancelled: boolean) {
    const map = this.owner.need()
    if (!map.update) return
    const known = error instanceof AgentFailure || error instanceof SourceFailure
    const problem = known ? `${error.message} O mapa anterior foi preservado.` : texts.unknown
    const { client } = map.update
    map.update = cancelled
      ? { ...map.update, status: 'cancelled', problem: texts.cancelled }
      : { ...map.update, status: 'failed', problem }
    this.owner.record(map, {
      ...{ at: new Date().toISOString(), by: clientNames[client], decisions: [] },
      title: cancelled ? 'Atualização com IA cancelada' : 'Atualização com IA não concluída',
      summary: map.update.problem,
      impact: 'Nenhum caso mudou.',
    })
    this.owner.save()
  }

  private async run(client: AdvisorClient, signal: AbortSignal) {
    const material = await this.owner.read()
    signal.throwIfAborted()
    // The question is about the map as it will be after the calculated part.
    const preview = structuredClone(this.owner.need())
    this.owner.join(preview, material, new Date().toISOString())
    const changed = unanalysed(preview, material.files)
    const { call, sent, waiting } = questionFor(preview, changed)
    this.step(1)
    const agent = this.owner.options.agents?.[client] ?? makers[client]()
    const reply = sent.length ? await agent(call, signal) : undefined
    signal.throwIfAborted()
    if (reply && !isAnswer(reply.answer)) throw new AgentFailure(texts.answer)
    this.step(2)
    // The person may have changed the selection meanwhile, so the map is copied again.
    const map = structuredClone(this.owner.need())
    const now = new Date().toISOString()
    const merged = this.owner.join(map, material, now)
    const applied = reply && applyAnswer(map, reply.answer, sent)
    if (reply && !applied) throw new AgentFailure(texts.answer)
    const read = sent.map((file) => file.path)
    this.close(map, { client, now, material, merged, applied, waiting, read })
  }

  private close(
    map: CoverageMap,
    result: {
      client: AdvisorClient
      now: string
      material: Material
      merged: MergeResult
      applied: Applied | undefined
      waiting: number
      read: string[]
    },
  ) {
    const { client, now, material, merged, applied, waiting, read } = result
    if (map.update) map.update = { ...map.update, step: 2, status: 'done', problem: '' }
    this.owner.record(map, {
      at: now,
      title: applied ? `Mapa atualizado com ${clientNames[client]}` : 'Mapa atualizado sem IA',
      summary: applied
        ? `Fontes lidas pela IA: ${read.slice(0, 8).join(', ')}${read.length > 8 ? ' e outras' : ''}.`
        : 'Nenhuma fonte nova para a IA ler. A atualização usou só cálculo.',
      impact: impactOf(merged, applied, waiting),
      by: applied ? clientNames[client] : 'Leitura das fontes, sem IA',
      decisions: merged.decisions,
    })
    this.owner.finish(map, material)
  }

  cancel() {
    this.controller?.abort()
  }
  /** Stop and wait, before the database closes. */
  async stop() {
    this.cancel()
    await this.task
  }
}
