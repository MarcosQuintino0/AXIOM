import { esc } from './html.js'
import { icon, type IconName } from './icons.js'

export type Tone = 'pass' | 'fail' | 'warn' | 'run' | 'idle'
export type Domain = 'pipeline' | 'run' | 'check' | 'source' | 'mission' | 'case' | 'advice'

export interface Status {
  label: string
  tone: Tone
  icon: IconName
}

const make = (label: string, tone: Tone, name: IconName): Status => ({ label, tone, icon: name })
const running = make('Em execução', 'run', 'sync')
const cancelled = make('Cancelado', 'idle', 'dash')
const pending = make('Pendente', 'idle', 'clock')
const inconclusive = make('Inconclusivo', 'warn', 'ask')
const unread = make('Sem leitura', 'warn', 'warn')

const table: Record<Domain, Record<string, Status>> = {
  pipeline: {
    success: make('Passou', 'pass', 'check'),
    failed: make('Falhou', 'fail', 'x'),
    running,
    canceled: cancelled,
    cancelled,
    skipped: make('Ignorado', 'idle', 'dash'),
    manual: make('Manual', 'idle', 'clock'),
    created: pending,
    pending,
    preparing: pending,
    scheduled: pending,
    waiting_for_resource: pending,
    none: unread,
  },
  run: {
    passed: make('Aprovado', 'pass', 'check'),
    // The authorized checks of a real ticket passed, which does not approve the ticket.
    matched: make('Sem divergência', 'pass', 'check'),
    failed: make('Reprovado', 'fail', 'x'),
    unknown: inconclusive,
    running,
    waiting: make('Aguarda aprovação', 'warn', 'ask'),
    paused: make('Em pausa', 'warn', 'pause'),
    interrupted: make('Interrompido', 'warn', 'pause'),
    error: make('Erro', 'fail', 'warn'),
    cancelled,
    pending,
  },
  check: {
    passed: make('Passou', 'pass', 'check'),
    failed: make('Diverge', 'fail', 'x'),
    unknown: inconclusive,
    running,
    pending,
  },
  source: {
    read: make('Lido', 'pass', 'check'),
    connected: make('Conectado', 'pass', 'check'),
    responding: make('Respondendo', 'pass', 'check'),
    ready: make('Pronto', 'pass', 'check'),
    enabled: make('Ativado', 'pass', 'check'),
    disabled: make('Desativado', 'idle', 'dash'),
    partial: make('Parcial', 'warn', 'warn'),
    none: unread,
  },
  mission: {
    queued: make('Na fila', 'idle', 'clock'),
    running: make('Executando', 'run', 'sync'),
    recovering: make('Recuperando', 'warn', 'sync'),
    paused: make('Em pausa', 'warn', 'pause'),
    ended: make('Encerrada', 'idle', 'dash'),
    cancelled: make('Cancelada', 'idle', 'dash'),
    error: make('Erro', 'fail', 'warn'),
  },
  case: {
    pending,
    running,
    analysis: make('Falha em análise', 'warn', 'warn'),
    waiting: make('Aguarda regra', 'warn', 'ask'),
    passed: make('Passou', 'pass', 'check'),
    failed: make('Falhou', 'fail', 'x'),
    unknown: inconclusive,
  },
  advice: {
    simulated: make('Simulada', 'idle', 'dash'),
    requested: make('Pedida', 'run', 'sync'),
    received: make('Recebida', 'idle', 'doc'),
    failed: make('Falhou', 'fail', 'x'),
    interrupted: make('Interrompida', 'warn', 'pause'),
  },
}

/** How a recorded status reads in its domain. An unknown status keeps the received text. */
export function statusOf(domain: Domain, status: string): Status {
  const known = Object.hasOwn(table[domain], status) ? table[domain][status] : undefined
  return known ?? make(status, 'idle', 'dash')
}

/** Status label with icon and word. It is not clickable. */
export function badge(domain: Domain, status: string) {
  const { label, tone, icon: name } = statusOf(domain, status)
  return `<span class="badge tone-${tone}">${icon(name, 15)}${esc(label)}</span>`
}
