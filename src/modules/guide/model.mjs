import { requireThat as check } from '../../core/store.mjs'
import { redact } from '../../context/safety.mjs'
import { verified } from '../planning.mjs'

const fields = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).every(key => keys.includes(key))

function text(value, name, max = 800) {
  check(typeof value === 'string' && value.trim() && value.length <= max,
    'Informe ' + name + ' como texto de até ' + max + ' caracteres')
  return redact(value.trim())
}

const ui = new Set(['click', 'fill', 'select', 'check', 'uncheck', 'press', 'text', 'controls', 'inspect', 'geometry', 'cells'])

// Only refer to evidence already collected in the mission. Rendering a report
// never replays a request, opens a database or copies whole rows.
function dataSource({mission, state, dir}, link) {
  if (link === undefined) return {status: mission.database ? 'not-linked' : 'not-authorized'}
  check(fields(link, ['run','step','idColumn']) && Number.isSafeInteger(link.step) && link.step > 0,
    'Em guide.database informe run e step da leitura')
  const run = state.runs.find(r => r.id === link.run)
  check(mission.database && run?.resultHash && !run.incompleteNetwork && ['passed','failed'].includes(run.status),
    'Leitura de banco ausente ou não autorizada')
  const plan = verified(dir, run, 'plan')
  const result = verified(dir, run, 'result')
  const step = plan.steps[link.step - 1]
  const row = result.observations?.find(o => o.step === link.step && o.action === 'database')
  const allowed = mission.database.tables?.[step?.table]
  check(step?.action === 'database' && Array.isArray(allowed) && Array.isArray(row?.value?.rows) &&
    [...step.columns,...Object.keys(step.where)].every(c => allowed.includes(c)) &&
    (!result.error || link.step < result.error.step), 'Indique uma consulta SQLite autorizada e executada')
  const {rows, hasMore} = row.value
  const {idColumn} = link
  const ids = []
  if (idColumn !== undefined) {
    check(step.columns.includes(idColumn) && /^(id|codigo|code|[a-z0-9_]+_id)$/i.test(idColumn),
      'idColumn deve indicar um identificador sintético selecionado')
    for (const record of rows.slice(0,3)) {
      const value = record[idColumn]
      check(Number.isSafeInteger(value) || (typeof value === 'string' && /^[\w-]{1,48}$/.test(value)),
        'Omita idColumn para identificadores não exibíveis')
      ids.push(redact(String(value)))
    }
  }
  return {status: rows.length ? 'found' : 'empty', run:run.id, step:link.step, at:run.started,
    table:step.table, columns:step.columns, filters:Object.keys(step.where), limit:step.limit ?? 10,
    count:rows.length, hasMore:!!hasMore, idColumn, ids}
}

function manualStep(row, observations) {
  check(fields(row,['title','instruction','expected','screen','target','kind','fields','at']),
    'Formato de passo inválido em guide.steps')
  const kind = row.kind ?? 'read'
  check(['button','field','row','read','api'].includes(kind), 'Tipo de ilustração inválido em guide.steps')
  const at = row.at
  const proof = observations.find(o => o.step === at)
  if (at !== undefined) {
    check(Number.isSafeInteger(at) && at > 0 && proof &&
      (kind === 'api' ? proof.action === 'api' : kind === 'read' || ui.has(proof.action)),
      'O passo at precisa corresponder a uma observação alcançada do mesmo tipo')
  }
  const pairs = row.fields ?? []
  check(Array.isArray(pairs) && pairs.length <= 8, 'Use até oito campos por desenho')
  return {
    title:text(row.title,'title',120), instruction:text(row.instruction,'instruction'),
    expected:text(row.expected,'expected'), kind, at,
    screen:row.screen === undefined ? undefined : text(row.screen,'screen',100),
    target:row.target === undefined && kind === 'read' ? undefined : text(row.target,'target',140),
    fields:pairs.map(pair => {
      check(Array.isArray(pair) && pair.length === 2, 'Use pares de rótulo e valor em fields')
      return [text(pair[0],'rótulo',80),text(pair[1],'valor',160)]
    }),
  }
}

export function reproductionGuide(ctx, finding, plan, result) {
  const g = finding.guide === undefined ? {} : finding.guide
  check(fields(g,['setup','rule','severity','control','steps','database']), 'Formato inválido em guide')
  const observations = (result.observations ?? []).filter(o => o.action === plan.steps[o.step - 1]?.action)
  const steps = g.steps
  if (steps !== undefined) check(Array.isArray(steps) && steps.length >= 1 && steps.length <= 24,
    'Use de 1 a 24 passos em guide.steps')
  if (g.severity !== undefined) check(['alta','média','baixa','crítica'].includes(g.severity),
    'Use gravidade crítica, alta, média ou baixa')
  const api = observations.some(o => o.action === 'api')
  const screen = observations.some(o => ui.has(o.action))
  return {
    channel:screen ? (api ? 'Tela e API' : 'Tela') : api ? 'API' : 'Observação técnica',
    severity:g.severity,
    rule:g.rule === undefined ? undefined : text(g.rule,'rule'),
    setup:g.setup === undefined ? undefined : text(g.setup,'setup'),
    control:g.control === undefined ? undefined : text(g.control,'control'),
    database:dataSource(ctx,g.database),
    steps:steps?.map(row => manualStep(row,observations)),
  }
}
