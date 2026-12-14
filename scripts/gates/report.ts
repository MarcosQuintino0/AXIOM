import { escapeHtml as escape } from '../observatory/view/format.js'
import { approved, passedGate, type Gate, type Result } from './policy.js'

const titles = { blocker: 'Obrigatório', warning: 'Alerta', insight: 'Informação' }
const labels = { passed: 'Passou', failed: 'Falhou', unavailable: 'Indisponível' }

function renderRow(item: Result) {
  const notes = item.warnings.map((note) => `<li>${escape(note)}</li>`).join('')
  const detail = notes
    ? `<details><summary>${item.warnings.length} alertas para revisão</summary><ol>${notes}</ol></details>`
    : ''
  const status = item.status === 'passed' && !passedGate(item) ? 'failed' : item.status
  const label = item.warnings.length && item.level === 'warning' ? 'Revisar' : labels[status]
  return `<article class="${status}"><div><strong>${escape(item.title)}</strong><span>${label}</span></div>
 <p>${titles[item.level]} · npm run ${escape(item.command)} · ${item.durationMs} ms · saída ${item.exitCode ?? 'ausente'}</p>
 ${item.status !== 'passed' || notes ? escape(item.action) : ''}${detail}</article>`
}

/** Bind the decision to this run and include evidence for every expected command. */
export function summary(profile: string, expected: Gate[], results: Result[]) {
  const ok = approved(expected, results)
  const missing = expected.filter((rule) => !results.some((row) => row.command === rule.command))
  const rows = results.map(renderRow).join('')
  const generatedAt = new Date().toISOString()
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <title>QA Intelligence · Verificações</title>
 <style>html{color-scheme:dark;background:#090f1a;color:#e5eef9;font:16px/1.6 system-ui}body{max-width:920px;margin:4vw auto;padding:0 1rem;overflow-wrap:anywhere}
 article{background:#121d2e;border:1px solid #253852;padding:1rem;margin:1rem 0;border-radius:12px}div{display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap}
 p{color:#b3c4db;margin:.3rem 0}span,.ok{color:#5ce0c0}.failed span,.unavailable span,.stop{color:#ffaca5}summary{color:#ffd379;cursor:pointer}li{margin:1rem 0}</style>
 <body><b>QA Intelligence / ${escape(profile)}</b><h1 class="${ok ? 'ok' : 'stop'}">${ok ? 'Perfil aprovado' : 'Integração bloqueada'}</h1>
 <p>${generatedAt} · ${results.length} de ${expected.length} verificações · ${results.reduce((count, item) => count + item.warnings.length, 0)} alertas. A decisão vale apenas para o perfil executado.</p>
 ${missing.map((rule) => '<p>Ausente · ' + escape(rule.title) + '</p>').join('')}${rows}</body></html>`
  return { html, data: { profile, generatedAt, ok, missing, results } }
}
