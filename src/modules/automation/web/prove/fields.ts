import type { Field, Recording, Scalar } from './recording.js'

/** Compare what was typed with what was sent despite masks and locale formats. */
function normalized(value: Scalar) {
  const text = String(value).trim()
  const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text)
  if (date) return `${date[3]}-${date[2]}-${date[1]}`
  const moment = /^(\d{4}-\d{2}-\d{2})[T ]/.exec(text)
  if (moment?.[1]) return moment[1]
  const number = /^(?:R\$\s*)?(-?\d{1,3}(?:\.\d{3})*|-?\d+),(\d+)$/.exec(text)
  if (number) return String(Number(`${number[1]?.replaceAll('.', '')}.${number[2]}`))
  return /^-?\d+(\.\d+)?$/.test(text) ? String(Number(text)) : text
}

/** Whether the test itself filled the value that was sent. */
export function typedBy(recording: Recording, value: Field) {
  const typed = new Set(recording.digitados.map((item) => normalized(item.valor)))
  return [value].flat().some((item) => String(item) !== '' && typed.has(normalized(item)))
}

/** Choices the screen offered for a sent value, from a select or radio group. */
export function choices(recording: Recording, value: Field) {
  if (Array.isArray(value)) return []
  const found = recording.digitados.findLast(
    (item) => item.valor === String(value) && item.opcoes.length > 1,
  )
  return found?.opcoes ?? []
}
