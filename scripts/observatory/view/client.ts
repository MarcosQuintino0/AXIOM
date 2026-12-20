// This module runs only in the offline HTML. All data is rendered as escaped markup at generation time.
function element<T extends HTMLElement>(selector: string, parent: ParentNode = document): T {
  const found = parent.querySelector<T>(selector)
  if (!found) throw new Error('Missing view element ' + selector)
  return found
}

function group<T extends HTMLElement>(selector: string, parent: ParentNode = document) {
  return Array.from(parent.querySelectorAll<T>(selector))
}

function showOne(buttons: HTMLButtonElement[], panels: HTMLElement[], target: number) {
  buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === target)))
  panels.forEach((panel, index) => {
    panel.hidden = index !== target
  })
}

function bindButtons(parent: ParentNode, buttonSelector: string, panelSelector: string) {
  const buttons = group<HTMLButtonElement>(buttonSelector, parent)
  const panels = group(panelSelector, parent)
  buttons.forEach((button, index) =>
    button.addEventListener('click', () => showOne(buttons, panels, index)),
  )
}

function bindDetail(panel: HTMLElement) {
  bindButtons(panel, '[data-tab]', '[data-content]')
  const picker = panel.querySelector<HTMLSelectElement>('[data-metric]')
  if (picker)
    picker.addEventListener('change', () => {
      group('[data-series]', panel).forEach((series, index) => {
        series.hidden = index !== picker.selectedIndex
      })
    })
}

function normalizeKey(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

function matching(
  row: HTMLButtonElement,
  query: string,
  category: string,
  status: string,
): boolean {
  if (category && row.dataset.category !== category) return false
  if (status === 'outcome' && row.dataset.outcome !== 'true') return false
  if (status === 'fail' && row.dataset.failure !== 'true') return false
  if (status === 'yes' && row.dataset.measured !== 'true') return false
  if (status === 'no' && row.dataset.measured !== 'false') return false
  return normalizeKey(element('b', row).textContent ?? '').includes(query)
}

function bindDirectory() {
  const rows = group<HTMLButtonElement>('[data-row]')
  const panels = group('[data-detail]')
  const search = element<HTMLInputElement>('#search')
  const category = element<HTMLSelectElement>('#category')
  const state = element<HTMLSelectElement>('#status')
  const clear = element<HTMLButtonElement>('#clear')
  const matches = element('#matches')
  const refresh = () => {
    const query = normalizeKey(search.value)
    rows.forEach((row) => {
      row.hidden = !matching(row, query, category.value, state.value)
    })
    const count = rows.filter((row) => !row.hidden).length
    matches.textContent = count + ' de ' + rows.length
    clear.hidden = !query && !category.value && !state.value
    element('#nothing').hidden = count > 0
    const active = rows.findIndex(
      (row) => !row.hidden && row.getAttribute('aria-pressed') === 'true',
    )
    showOne(rows, panels, active >= 0 ? active : rows.findIndex((row) => !row.hidden))
    element('.rows').scrollTop = 0
  }
  rows.forEach((row, index) =>
    row.addEventListener('click', () => {
      showOne(rows, panels, index)
      const panel = panels[index]
      if (panel && matchMedia('(max-width: 780px)').matches) {
        element('h2', panel).focus({ preventScroll: true })
        panel.scrollIntoView({ block: 'start' })
      }
    }),
  )
  clear.addEventListener('click', () => {
    search.value = ''
    category.value = ''
    state.value = ''
    refresh()
    search.focus()
  })
  search.addEventListener('input', refresh)
  category.addEventListener('change', refresh)
  state.addEventListener('change', refresh)
  refresh()
}

function bindScreens() {
  const buttons = group<HTMLButtonElement>('[data-page]')
  const panels = buttons.map((button) => element('#' + button.getAttribute('aria-controls')))
  const location = document.querySelector('#orbit-location')
  buttons.forEach((button, index) =>
    button.addEventListener('click', () => {
      showOne(buttons, panels, index)
      if (location) location.textContent = button.textContent
      window.scrollTo(0, 0)
    }),
  )
  const toggle = document.querySelector('#orbit-toggle')
  toggle?.addEventListener('click', () => {
    const compact = document.body.classList.toggle('orbit-compact')
    toggle.textContent = compact ? '»' : '«'
    toggle.setAttribute('aria-expanded', String(!compact))
    toggle.setAttribute('aria-label', compact ? 'Expandir menu' : 'Recolher menu')
  })
}

bindScreens()
group('[data-detail]').forEach(bindDetail)
bindDirectory()

function jump(target: string) {
  const tab = group<HTMLButtonElement>('[data-page]').find(
    (button) => button.getAttribute('aria-controls') === target,
  )
  if (!tab) return
  tab.click()
  tab.focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

group('[data-jump]').forEach((button) =>
  button.addEventListener('click', () => jump(button.dataset.jump ?? '')),
)
group('[data-skill]').forEach((button) =>
  button.addEventListener('click', () => {
    jump('skills')
    element<HTMLButtonElement>('#clear').click()
    const selected = group<HTMLButtonElement>('[data-row]').find(
      (row) => element('b', row).textContent === button.dataset.skill,
    )
    if (!selected) return
    selected.click()
    const panel = element('[data-detail]:not([hidden])')
    element<HTMLButtonElement>('[data-tab]', panel).click()
    const picker = panel.querySelector<HTMLSelectElement>('[data-metric]')
    if (picker) {
      const index = Number(button.dataset.group)
      if (Number.isInteger(index) && index >= 0 && index < picker.options.length) {
        picker.selectedIndex = index
        picker.dispatchEvent(new Event('change'))
      }
    }
    element('h2', panel).focus({ preventScroll: true })
    panel.scrollIntoView({ block: 'start' })
  }),
)

function bindArea(panel: HTMLElement) {
  const chart = element('.v4-chart', panel)
  const detail = element('[data-drill]', panel)
  const columns = group('[data-column]', chart)
  bindButtons(chart, '[data-column]', '[data-reading]')
  bindButtons(detail, '[data-individual]', '[data-single]')
  const switchView = (open: boolean) => {
    chart.hidden = open
    detail.hidden = !open
    for (const item of group<HTMLDetailsElement>('details[open]', detail)) item.open = false
    const focus = open
      ? '[data-single]:not([hidden]) [data-back-chart]'
      : '[data-column][aria-pressed=true]'
    element(focus, panel).focus()
    window.scrollTo(0, 0)
  }
  const options = group('[data-individual]', detail)
  group('[data-individual]', chart).forEach((button, i) => {
    button.addEventListener('click', () => options[i]?.click())
  })
  options.forEach((button, i) =>
    button.addEventListener('click', () => {
      columns[i]?.click()
      switchView(true)
    }),
  )
  for (const back of group('[data-back-chart]', detail))
    back.addEventListener('click', () => switchView(false))
}

function bindDashboard(root: HTMLElement) {
  const nav = element('.v4-side', root)
  bindButtons(root, '.v4-side [data-v4-area]', '[data-v4-screen]')
  group('[data-v4-screen]:has(.v4-chart)', root).forEach(bindArea)
  const buttons = group('[data-v4-area]', nav)
  for (const button of buttons)
    button.addEventListener('click', () => {
      root
        .querySelector<HTMLElement>(
          '[data-v4-screen]:not([hidden]) [data-drill]:not([hidden]) [data-single]:not([hidden]) [data-back-chart]',
        )
        ?.click()
      element('#v4-content').focus()
      window.scrollTo(0, 0)
    })
  group('.v4-summary-card', root).forEach((card, i) =>
    card.addEventListener('click', () => buttons[i + 1]?.click()),
  )
  const change = (technical: boolean) => {
    root.hidden = technical
    element('#technical').hidden = !technical
    document.body.classList.toggle('v4-active', !technical)
    element(technical ? '#v4-return' : '[data-technical]').focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
  element('[data-technical]').addEventListener('click', () => change(true))
  element('#v4-return').addEventListener('click', () => change(false))
}
const dashboard = document.querySelector<HTMLElement>('#v4')
if (dashboard) bindDashboard(dashboard)
