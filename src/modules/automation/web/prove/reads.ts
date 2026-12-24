import { isRecord } from '../../../../contracts/record.js'
import type { Call, Recording } from './recording.js'

export interface ReadShape {
  call: Call
  lists: number
  filled: number
  /** Scalar paths (list indexes removed) whose value appears on screen. */
  shown: string[]
}

function parsed(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text)
    return value
  } catch {
    return undefined
  }
}

function onScreen(value: unknown, screen: string) {
  if (typeof value === 'string') return value.trim().length >= 3 && screen.includes(value.trim())
  if (typeof value !== 'number' || value <= 1) return false
  return screen.includes(String(value)) || screen.includes(value.toLocaleString('pt-BR'))
}

function walkList(value: unknown[], path: string, shape: ReadShape, screen: string) {
  shape.lists++
  if (value.length) shape.filled++
  for (const item of value) walk(item, path + '[]', shape, screen)
}

function walk(value: unknown, path: string, shape: ReadShape, screen: string) {
  if (Array.isArray(value)) walkList(value, path, shape, screen)
  else if (isRecord(value)) {
    for (const [name, item] of Object.entries(value))
      walk(item, path ? `${path}.${name}` : name, shape, screen)
  } else if (onScreen(value, screen) && !shape.shown.includes(path)) shape.shown.push(path)
}

/** What a successful read offers to tamper with: JSON lists and values, or table rows. */
export function readShape(call: Call, recording: Recording): ReadShape {
  const shape: ReadShape = { call, lists: 0, filled: 0, shown: [] }
  const json = parsed(call.corpo)
  if (json !== undefined) walk(json, '', shape, recording.tela)
  else if (/<tbody[^>]*>[\s\S]*?<tr/i.test(call.corpo)) {
    shape.lists = 1
    shape.filled = 1
  }
  return shape
}
