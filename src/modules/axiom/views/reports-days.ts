const two = (value: number) => String(value).padStart(2, '0')
const month = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

/** Heading of one day of the list, such as "Ontem, 22 de dezembro". */
export function dayName(iso: string, now = new Date()) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Data desconhecida'
  const year = date.getFullYear() === now.getFullYear() ? '' : ` de ${date.getFullYear()}`
  const name = month.format(date) + year
  if (sameDay(date, now)) return 'Hoje, ' + name
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  return sameDay(date, yesterday) ? 'Ontem, ' + name : name
}

/** Local hour and minute of one attempt. */
export function clock(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : `${two(date.getHours())}:${two(date.getMinutes())}`
}
