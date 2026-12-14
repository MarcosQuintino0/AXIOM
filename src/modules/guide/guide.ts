// Runs offline in the generated document. No requests, HTML input or session writes.
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const frames = [...document.querySelectorAll<HTMLElement>('[data-frame]')]
const steps = [...document.querySelectorAll<HTMLElement>('.step')]
const dialog = document.querySelector('dialog')!
let current = 0

function draw(i: number) {
  current = i
  frames.forEach((frame, k) => {
    frame.hidden = k !== i
    steps[k]!.querySelector('button')!.setAttribute('aria-current', k === i ? 'step' : 'false')
    steps[k]!.querySelector<HTMLElement>('.copy')!.hidden = k !== i
  })
  byId<HTMLButtonElement>('prev').disabled = !i
  byId('count').textContent = 'Passo ' + (i + 1) + ' de ' + frames.length
  byId('next').textContent = i === frames.length - 1 ? 'Validar resultado' : 'Próximo passo →'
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
const outcome = byId<HTMLSelectElement>('outcome')
function record() {
  return [
    document.title,
    byId('prova').querySelector('p')!.textContent,
    outcome.value || 'Pendente',
    byId<HTMLTextAreaElement>('notes').value.trim(),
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
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\uFEFF', record()], { type: 'text/plain;charset=utf-8' }))
  a.download = 'validacao-' + document.querySelector('main')!.dataset.finding + '.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
draw(0)
