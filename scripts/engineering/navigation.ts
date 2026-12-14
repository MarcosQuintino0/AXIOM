const files = Array.from(document.querySelectorAll<HTMLElement>('[data-file]'))
const search = document.querySelector<HTMLInputElement>('#filter')
const scope = document.querySelector<HTMLSelectElement>('#scope')
const list = document.querySelector<HTMLElement>('#files')
const order = document.querySelector<HTMLSelectElement>('#order')
const count = document.querySelector<HTMLElement>('#count')
const heading = document.querySelector<HTMLElement>('#active')

function navigateMap(id = location.hash.slice(1)) {
  const panel = document.getElementById(id) ?? document.querySelector<HTMLElement>('[data-panel]')
  if (!panel?.matches('[data-panel]')) return
  for (const item of document.querySelectorAll<HTMLElement>('[data-panel]'))
    item.hidden = item !== panel
  for (const item of files)
    item.setAttribute('aria-current', String(item.getAttribute('href') === '#' + panel.id))
  if (heading) heading.textContent = panel.dataset.panel ?? ''
}

function matches(file: HTMLElement, selectedLayer: string, query: string) {
  const path = file.dataset.file ?? ''
  return (
    (!selectedLayer || file.dataset.layer === selectedLayer) && path.toLowerCase().includes(query)
  )
}

function selectFiles() {
  const field = order?.value ?? 'rank'
  const selectedLayer = scope?.value ?? ''
  const query = search?.value.toLowerCase().trim() ?? ''
  let total = 0
  files.sort(
    (left, right) =>
      Number(right.dataset[field]) - Number(left.dataset[field]) ||
      (left.dataset.file ?? '').localeCompare(right.dataset.file ?? ''),
  )
  for (const file of files) {
    file.hidden = !matches(file, selectedLayer, query)
    if (!file.hidden) total++
    list?.append(file)
  }
  if (count) count.textContent = total + ' de ' + files.length + ' arquivos'
}
search?.addEventListener('input', selectFiles)
scope?.addEventListener('change', selectFiles)
order?.addEventListener('change', selectFiles)
window.addEventListener('hashchange', () => navigateMap())
// Fragment links in srcdoc otherwise resolve against the parent report URL.
if (window.parent !== window) {
  document.addEventListener('click', (event) => {
    const anchor = event.target instanceof Element && event.target.closest('a[href^="#"]')
    if (!anchor) return
    event.preventDefault()
    navigateMap(anchor.getAttribute('href')?.slice(1))
    heading?.scrollIntoView({ block: 'nearest' })
  })
}
selectFiles()
navigateMap()
export {}
