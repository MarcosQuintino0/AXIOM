import { esc } from './html.js'
import { icon, type IconName } from './icons.js'
import type { Tone } from './status.js'

const toneIcons: Record<Tone, IconName> = {
  pass: 'check',
  fail: 'x',
  warn: 'warn',
  run: 'sync',
  idle: 'lock',
}

export interface NoticeOptions {
  lead?: string
  icon?: IconName
  /** One link to where the problem is solved. */
  actionHtml?: string
}

/** Information that changes how to read the screen. Keep it next to what it explains. */
export function notice(tone: Tone, text: string, options: NoticeOptions = {}) {
  const lead = options.lead ? `<strong>${esc(options.lead)}</strong> ` : ''
  return `<div class="notice tone-${tone}">${icon(options.icon ?? toneIcons[tone])}<span>${lead}${esc(text)}</span>${options.actionHtml ?? ''}</div>`
}

export interface BannerOptions {
  /** Needed when the tone has more than one meaning, such as an inconclusive verdict. */
  icon?: IconName
  asideHtml?: string
}

/** The main result of a screen. Use once, at the top. */
export function banner(tone: Tone, title: string, text: string, options: BannerOptions = {}) {
  const mark = icon(options.icon ?? toneIcons[tone], 28)
  return `<section class="banner tone-${tone}"><span class="banner-mark">${mark}</span><div class="banner-text"><h2>${esc(title)}</h2><p>${esc(text)}</p></div>${options.asideHtml ?? ''}</section>`
}
