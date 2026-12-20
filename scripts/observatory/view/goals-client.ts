function normalizeGoalQuery(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
}

function findGoalInputs(form: HTMLFormElement) {
  const query = form.querySelector<HTMLInputElement>('[name="query"]')
  const area = form.querySelector<HTMLSelectElement>('[name="area"]')
  const status = form.querySelector<HTMLSelectElement>('[name="status"]')
  const authority = form.querySelector<HTMLSelectElement>('[name="authority"]')
  return query && area && status && authority ? { query, area, status, authority } : undefined
}

function resetGoalInputs(inputs: NonNullable<ReturnType<typeof findGoalInputs>>, area = ''): void {
  inputs.query.value = ''
  inputs.area.value = area
  inputs.status.value = ''
  inputs.authority.value = ''
}

function searchableGoal(row: HTMLElement): string {
  const label = row.querySelector('h4')?.textContent ?? ''
  const description = row.querySelector('[data-orbit-goal-search]')?.textContent ?? ''
  return normalizeGoalQuery(`${row.dataset.id ?? ''} ${label} ${description}`)
}

function focusGoal(
  rows: HTMLElement[],
  areaId: string,
  goalId: string | undefined,
  section: HTMLElement,
): void {
  const match = rows.find((row) => row.dataset.area === areaId && row.dataset.id === goalId)
  const heading =
    match?.querySelector<HTMLElement>('h4') ??
    section.querySelector<HTMLElement>('[data-orbit-goal-section]:not([hidden]) h3') ??
    section.querySelector<HTMLElement>('h1')
  const detail = match?.querySelector('details')
  if (detail) detail.open = true
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'start' })
}

function bindOrbitGoalFilters(): void {
  const form = document.querySelector<HTMLFormElement>('[data-orbit-goal-filters]')
  const section = form?.closest<HTMLElement>('.orbit-goals')
  if (!form || !section) return
  const inputs = findGoalInputs(form)
  const count = section.querySelector('[data-orbit-goal-count]')
  const empty = section.querySelector<HTMLElement>('[data-orbit-goal-empty]')
  if (!inputs || !count || !empty) return

  const rows = Array.from(section.querySelectorAll<HTMLElement>('[data-orbit-goal-row]'))
  const groups = Array.from(section.querySelectorAll<HTMLElement>('[data-orbit-goal-section]'))
  const goalTexts = rows.map(searchableGoal)
  const refresh = () => {
    const query = normalizeGoalQuery(inputs.query.value)
    rows.forEach((row, index) => {
      row.hidden =
        (!!inputs.area.value && row.dataset.area !== inputs.area.value) ||
        (!!inputs.status.value && row.dataset.status !== inputs.status.value) ||
        (!!inputs.authority.value && row.dataset.authority !== inputs.authority.value) ||
        !(goalTexts[index] ?? '').includes(query)
    })
    groups.forEach((group) => {
      const areaSelected = !inputs.area.value || group.dataset.area === inputs.area.value
      const areaOnly = !query && !inputs.status.value && !inputs.authority.value
      const unavailable = areaOnly && !!group.querySelector('[data-orbit-goal-area-empty]')
      group.hidden =
        !areaSelected ||
        (!unavailable && !group.querySelector('[data-orbit-goal-row]:not([hidden])'))
    })
    const visible = rows.filter((row) => !row.hidden).length
    count.textContent = `${visible} de ${rows.length} metas`
    empty.hidden = groups.some((group) => !group.hidden)
  }

  form.addEventListener('submit', (event) => event.preventDefault())
  form.addEventListener('input', refresh)
  form.addEventListener('change', refresh)
  form.addEventListener('reset', (event) => {
    event.preventDefault()
    resetGoalInputs(inputs)
    refresh()
  })

  document.querySelectorAll<HTMLButtonElement>('[data-jump="goals"]').forEach((button) => {
    button.addEventListener('click', () => {
      queueMicrotask(() => {
        resetGoalInputs(inputs, button.dataset.area)
        refresh()
        if (inputs.area.value) focusGoal(rows, inputs.area.value, button.dataset.goalId, section)
      })
    })
  })
}

bindOrbitGoalFilters()
