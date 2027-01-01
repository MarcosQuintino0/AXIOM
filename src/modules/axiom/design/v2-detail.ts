/** Pieces of the investigation page. Parameters ending in `Html` are trusted markup. */
import { esc, join } from './html.js'
import { lucide, type LucideName } from './lucide.js'
import { blockTitle } from './v2.js'

/** Region that refreshes alone. `detailScript` replaces only the regions that changed. */
export const part = (name: string, html: string) =>
  `<div class="v2-part" data-part="${esc(name)}">${html}</div>`

export interface BlockProps {
  /** Target of the links in the list of phases. */
  id: string
  icon: LucideName
  title: string
  asideHtml?: string
}

/** One subject of the investigation, with its address in the page. */
export function block({ id, icon, title, asideHtml }: BlockProps, ...bodyHtml: string[]) {
  return `<section class="v2-block" id="${esc(id)}" tabindex="-1">${blockTitle(icon, title, asideHtml)}${join(...bodyHtml)}</section>`
}

export interface BandProps {
  /** Such as `Etapa 4 de 5`. */
  position: string
  text: string
  working: boolean
  icon: LucideName
  done: number
  /** Zero when nobody knows how much is left. Then there is no bar. */
  total: number
  actionsHtml?: string
}

/** What is happening now. The bar counts recorded work and never estimates time. */
export function band(props: BandProps) {
  const { position, text, working, icon, done, total, actionsHtml = '' } = props
  const now = `<div class="v2-band-now${working ? ' working' : ''}">${lucide(icon, 25)}<div><small>${esc(position)}</small><h2>${esc(text)}</h2></div></div>`
  const bar = total
    ? `<progress aria-label="Trabalho registrado" max="${total}" value="${done}"></progress>`
    : ''
  return `<section class="v2-block v2-band" id="now" aria-label="Andamento" tabindex="-1"><div class="v2-band-row">${now}${actionsHtml}</div>${bar}</section>`
}

export interface PhaseLink {
  label: string
  state: 'done' | 'now' | 'next'
  /** Word beside the current phase, such as `Agora` or `Pausa`. */
  note?: string
  /** ID of the block that shows what this phase produced. */
  target: string
}

const phaseIcons: Record<PhaseLink['state'], LucideName> = {
  done: 'circle-check',
  now: 'circle-dot',
  next: 'circle-dashed',
}

function phase({ label, state, note, target }: PhaseLink) {
  const inner = `${lucide(phaseIcons[state], 17)}${esc(label)}`
  if (state === 'next') return `<li class="next"><span class="v2-phase">${inner}</span></li>`
  const aside =
    state === 'done'
      ? `<span class="sr">, concluída</span>${lucide('chevron-right', 14)}`
      : `<small>${esc(note ?? 'Agora')}</small>`
  const current = state === 'now' ? ' aria-current="step"' : ''
  return `<li class="${state}"><a href="#${esc(target)}"${current}>${inner}${aside}</a></li>`
}

/** The phases of the work. A phase that started leads to its block in the same page. */
export const phases = (items: PhaseLink[]) =>
  `<section class="v2-block" aria-label="Etapas"><ol class="v2-phases">${items.map(phase).join('')}</ol></section>`

export interface LineProps {
  title: string
  /** Lines below the title. Only a difference receives the failure colour. */
  lines: { text: string; tone?: 'ok' | 'off' }[]
  markHtml: string
  current?: boolean
  href?: string
}

/** One scenario, area or agent task with its status on the right. */
export function line({ title, lines, markHtml, current = false, href }: LineProps) {
  const small = lines
    .map(
      ({ text, tone }) =>
        `<small${tone ? ` class="v2-${tone}"` : ''}><span class="v2-literal">${esc(text)}</span></small>`,
    )
    .join('')
  const inner = `<div><strong>${esc(title)}</strong>${small}</div>${markHtml}`
  const name = `v2-line${current ? ' now' : ''}`
  return href === undefined
    ? `<div class="${name}">${inner}</div>`
    : `<a class="${name}" href="${esc(href)}">${inner}</a>`
}

/** Text written by an agent, exactly as received. Only markup characters are escaped. */
const literal = (text: string) => `<p class="v2-literal">${esc(text)}</p>`

/** The same text with its bold marks and headings as formatting. No word is added or removed. */
export function prose(text: string) {
  const html = esc(text)
    .replace(
      /^#{1,6} +(.+)$/gm,
      (_line, title: string) => `<strong>${title.replaceAll('**', '')}</strong>`,
    )
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  return `<p class="v2-literal">${html}</p>`
}

export interface AgentProps {
  name: string
  /** Client and model. */
  detail: string
  markHtml: string
  /** What this agent did or is doing, from the records. */
  tasks: string[]
  answers: AgentText[]
}
export interface AgentText {
  id: string
  /** Task, time and cost. */
  about: string
  /** Why the engine did not use the answer. */
  problem?: string
  texts: string[]
  /** Show bold marks and headings as formatting. The whole answer keeps the original. */
  formatted?: boolean
  /** The whole answer as it arrived. */
  raw?: string
}

function said({ id, about, problem, texts, raw, formatted }: AgentText) {
  const why = problem ? `<small class="v2-off">${esc(problem)}</small>` : ''
  const whole = raw
    ? disclosure({ id, label: 'Resposta integral', kind: 'raw' }, `<pre>${esc(raw)}</pre>`)
    : ''
  return `<div class="v2-answer"><small>${esc(about)}</small>${why}${texts.map(formatted ? prose : literal).join('')}${whole}</div>`
}

/** One agent: who it is, what it did and the text it wrote. */
export function agentCard({ name, detail, markHtml, tasks, answers }: AgentProps) {
  const head = `<div class="v2-agent-head"><div class="v2-agent-name">${lucide('bot', 19)}<div><strong>${esc(name)}</strong><small>${esc(detail)}</small></div></div>${markHtml}</div>`
  const work = tasks.map((task) => `<small class="v2-task">${esc(task)}</small>`).join('')
  return `<div class="v2-agent">${head}${work}${answers.map(said).join('')}</div>`
}

/** What follows a conclusion: a draft, a correction or the origin of a rule. */
export const resolution = (icon: LucideName, title: string, ...bodyHtml: string[]) =>
  `<div class="v2-resolution">${blockTitle(icon, title)}${join(...bodyHtml)}</div>`

/** The facts behind the conclusion, in the order they were recorded. */
export function reasoning(title: string, steps: { text: string; href?: string }[]) {
  const step = ({ text, href }: (typeof steps)[number]) => {
    const inner = `${lucide('corner-down-right', 16)}<span>${esc(text)}</span>`
    return href === undefined
      ? `<div class="v2-step">${inner}</div>`
      : `<a href="${esc(href)}">${inner}</a>`
  }
  return `<div class="v2-how">${blockTitle('list-checks', title)}${steps.map(step).join('')}</div>`
}

/** Content that stays closed until asked. The ID keeps it open while the page refreshes. */
export const disclosure = (
  props: { id: string; label: string; kind: 'log' | 'more' | 'raw' },
  html: string,
) =>
  `<details id="${esc(props.id)}" class="v2-${props.kind}${props.kind === 'log' ? ' v2-block' : ''}"><summary>${esc(props.label)}</summary>${html}</details>`

/** Recorded events, oldest first. */
export function records(items: { time: string; source: string; text: string }[]) {
  if (!items.length) return '<p>Nenhum registro.</p>'
  const item = ({ time, source, text }: (typeof items)[number]) =>
    `<li><time>${esc(time)}</time><span>${esc(source)}</span><span class="v2-literal">${esc(text)}</span></li>`
  return `<ol class="v2-records">${items.map(item).join('')}</ol>`
}
