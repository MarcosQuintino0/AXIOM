import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isRecord } from '../../contracts/record.js'

const separator = ' › '
/** Runs inside Playwright in list mode, so it describes the tests without running any. */
const reporter = `module.exports = class {
  onBegin(_, suite) {
    const tests = suite.allTests().map((test) => ({
      name: test.titlePath().slice(3).join('${separator}'),
      base: String(test.parent.project()?.use.baseURL ?? ''),
      retries: test.retries,
    }))
    require('node:fs').writeFileSync(process.env.AXIOM_PLAN_FILE, JSON.stringify(tests))
  }
  printsToStdio() { return false }
}
`

/** Only the approved titles, whole: `criar` must not reach `criar e apagar tudo`. */
export function filterOf(names: string[]) {
  const literal = (text: string) => text.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`)
  const titles = names.map((name) => name.split(separator).map(literal).join('(?: › | )'))
  return String.raw`(?:^|\s)(?:${titles.join('|')})(?: @\S+)*$`
}

/** Files used to ask Playwright what it would run. */
export async function planFiles(area: string) {
  const script = join(area, 'plan.cjs')
  await writeFile(script, reporter)
  return { script, output: join(area, 'plan.json') }
}

function originOf(address: string) {
  return URL.canParse(address) ? new URL(address).origin : ''
}

/** Why the suite must not run, or empty when it matches exactly what the operator approved. */
export async function refusal(output: string, names: string[], base: string) {
  const data: unknown = await readFile(output, 'utf8')
    .then(JSON.parse)
    .catch(() => undefined)
  if (!Array.isArray(data)) return 'O Playwright não listou os testes da pasta local.'
  const tests = data.filter(isRecord)
  if (!tests.length) return 'Nenhum teste da pasta local tem o nome que está no plano.'
  const extra = tests.find((item) => !names.includes(String(item.name)))
  if (extra) return `A seleção alcança um teste fora do plano: ${String(extra.name).slice(0, 200)}.`
  const again = tests.find((item) => Number(item.retries) > 0)
  if (again)
    return `O teste ${String(again.name).slice(0, 200)} repete sozinho quando falha, o que esconde falha intermitente.`
  const away = tests.find((item) => originOf(String(item.base)) !== new URL(base).origin)
  if (!away) return ''
  const found = originOf(String(away.base)) || 'nenhum endereço'
  return `Os testes apontam para ${found}, e não para ${base}. Ajuste o baseURL do Playwright.`
}
