const two = (value: number) => String(value).padStart(2, '0')
const day = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

/** Local date and time as the panel writes it: today, yesterday or the full date. */
export function when(iso: string, now = new Date()) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Horário desconhecido'
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`
  if (day(date) === day(now)) return 'Hoje, ' + time
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (day(date) === day(yesterday)) return 'Ontem, ' + time
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()}, ${time}`
}

/** Quantity that agrees with its number, such as "1 critério" and "3 critérios". */
export function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}
