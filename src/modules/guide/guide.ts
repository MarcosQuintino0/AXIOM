// Runs offline in the generated document. No requests, HTML input or session writes.
function byId(id: string) {
  const element = document.getElementById(id)
  if (!element) throw new Error('Missing guide element: ' + id)
  return element
}

function control<T extends HTMLElement>(id: string, expected: new () => T) {
  const element = byId(id)
  if (!(element instanceof expected)) throw new Error('Invalid guide control: ' + id)
  return element
}
const frames = [...document.querySelectorAll<HTMLElement>('[data-frame]')]
const steps = [...document.querySelectorAll<HTMLElement>('.step')]
const dialog = document.querySelector('dialog')!
let current = 0

function draw(stepIndex: number) {
  current = stepIndex
  frames.forEach((frame, index) => {
    frame.hidden = index !== stepIndex
    steps[index]!.querySelector('button')!.setAttribute(
      'aria-current',
      index === stepIndex ? 'step' : 'false',
    )
    steps[index]!.querySelector<HTMLElement>('.copy')!.hidden = index !== stepIndex
  })
  control('prev', HTMLButtonElement).disabled = stepIndex === 0
  byId('count').textContent = 'Passo ' + (stepIndex + 1) + ' de ' + frames.length
  byId('next').textContent =
    stepIndex === frames.length - 1 ? 'Validar resultado' : 'Próximo passo →'
  if (dialog.open) enlarge()
}

function enlarge() {
  byId('large').replaceChildren(frames[current]!.cloneNode(true))
  if (!dialog.open) dialog.showModal()
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return
  const button = event.target.closest('button')
  if (!button) return
  if (button.hasAttribute('data-index')) draw(Number(button.dataset.index))
  if (button.hasAttribute('data-next')) {
    if (current === frames.length - 1) byId('outcome').focus()
    else draw(current + 1)
  }
})
byId('prev').onclick = () => draw(current - 1)
byId('reset').onclick = () => draw(0)
byId('zoom').onclick = enlarge
byId('dismiss').onclick = () => dialog.close()
byId('print').onclick = () => window.print()
const outcome = control('outcome', HTMLSelectElement)
function record() {
  return [
    document.title,
    byId('prova').querySelector('p')!.textContent,
    outcome.value || 'Pendente',
    control('notes', HTMLTextAreaElement).value.trim(),
  ].join('\n')
}
outcome.onchange = () => {
  byId('badge').textContent = outcome.value || 'Validação manual pendente'
}
window.addEventListener('beforeprint', () => {
  byId('saved').textContent = record()
})
document.querySelector('form')!.onsubmit = (event) => {
  event.preventDefault()
  const download = document.createElement('a')
  download.href = URL.createObjectURL(
    new Blob(['\uFEFF', record()], { type: 'text/plain;charset=utf-8' }),
  )
  download.download = 'validacao-' + document.querySelector('main')!.dataset.finding + '.txt'
  download.click()
  setTimeout(() => URL.revokeObjectURL(download.href), 5000)
}
draw(0)
