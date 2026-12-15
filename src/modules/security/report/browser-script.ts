import { isRecord } from '../../../contracts/record.js'
import type { BurstRules } from './burst-script.js'

const TEMPLATE = `
const blocked = []
const dialogs = []
const redirects = []
let consoleErrors = 0
const inScope = (url) => /^(?:data|blob|about):/i.test(url) || ORIGINS.includes(new URL(url).origin)
const fill = (text) =>
  String(text).replace(/\\$\\{?([A-Za-z_]\\w*)\\}?/g, (_all, name) => {
    if (name !== 'BASE' && !ALLOWED.includes(name)) throw new Error('Variável não permitida: ' + name)
    if (process.env[name] === undefined) throw new Error('Defina ' + name + ' antes (export ' + name + '=...)')
    return process.env[name]
  })
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ serviceWorkers: 'block' })
context.setDefaultTimeout(5000)
await context.route('**/*', async (route) => {
  let target = route.request().url()
  if (/^(?:data|blob|about):/i.test(target)) return route.continue()
  for (let hop = 0; hop < 5; hop++) {
    if (!inScope(target)) {
      blocked.push('tentou acessar ' + target + ' — bloqueado')
      return route.abort('blockedbyclient')
    }
    if (PASSIVE && !['GET', 'HEAD'].includes(route.request().method())) {
      blocked.push('método ' + route.request().method() + ' bloqueado em missão passiva')
      return route.abort('blockedbyclient')
    }
    const response = await route.fetch({ url: target, maxRedirects: 0 })
    const location = response.headers()['location']
    if (response.status() < 300 || response.status() > 399 || !location) return route.fulfill({ response })
    target = new URL(location, target).href
    if (inScope(target)) redirects.push(target)
  }
  return route.abort('failed')
})
const page = await context.newPage()
page.on('dialog', (dialog) => {
  dialogs.push(dialog.type() + ': ' + dialog.message())
  void dialog.dismiss()
})
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors++
})
for (const step of [{ acao: 'goto', url: START }, ...steps]) {
  try {
    if (step.acao === 'goto') await page.goto(fill(step.url))
    else if (step.acao === 'fill') await page.fill(step.seletor, fill(step.valor))
    else if (step.acao === 'click') await page.click(step.seletor)
    else await page.waitForTimeout(step.ms ?? 500)
  } catch (error) {
    blocked.push('passo ' + step.acao + ' falhou: ' + String(error.message).split('\\n')[0])
  }
}
console.log('URL final:', page.url())
console.log('Navegações bloqueadas:', blocked.length ? '\\n- ' + blocked.join('\\n- ') : 'nenhuma')
console.log('Diálogos JS:', dialogs.length ? '\\n- ' + dialogs.join('\\n- ') : 'nenhum')
console.log('Erros de console:', consoleErrors)
await browser.close()
`

/**
 * A Node + Playwright script that repeats a browser check without the QA CLI. It embeds the allowed
 * origins of the mission and aborts everything else, like the CLI does.
 */
export function portableBrowserScript(specJson: string, rules: BurstRules): string | undefined {
  let spec: unknown
  try {
    spec = JSON.parse(specJson)
  } catch {
    return undefined
  }
  if (!isRecord(spec) || typeof spec['inicio'] !== 'string' || !rules.origins?.length)
    return undefined
  const steps = Array.isArray(spec['passos']) ? spec['passos'] : []
  const raw: unknown = spec['variaveis']
  const names = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string')
    : []
  return `// navegador.mjs: npm i playwright && npx playwright install chromium
import { chromium } from 'playwright'
const ORIGINS = ${JSON.stringify(rules.origins)}
const PASSIVE = ${rules.cap === 0}
const START = ${JSON.stringify(spec['inicio'])}
const ALLOWED = ${JSON.stringify(['BASE', ...names])}
const steps = ${JSON.stringify(steps, null, 2)}
${TEMPLATE}`
}
