import type { JsonObject } from '../core/types.js'
const escape = (t: unknown) =>
  String(t ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
export function html(r: JsonObject) {
  const h = escape
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Intelligence • Investigação</title>
  <style>body{color:#edf2fb;background:#09131e;font:16px/1.55 system-ui;margin:auto;padding:5%;max-width:920px;overflow-wrap:anywhere}small,a,summary{color:#64dfcb}section,details{padding:1.2em;background:#112231;margin:12px 0;border-radius:12px}h2{line-height:1.3}dt{font-weight:bold;color:#a2c9f5}dd{margin:0 0 1em;white-space:pre-wrap}summary{cursor:pointer}</style>
  <style>:root{color-scheme:dark;print-color-adjust:exact;-webkit-print-color-adjust:exact}.guide{display:inline-block;text-decoration:none;padding:10px 16px;border-radius:9px;background:#5644bd;color:white;font-weight:650}</style>
  <small>QA INTELLIGENCE / INVESTIGAÇÃO LOCAL</small><h1>${h(r.mission)}</h1>
  <p>${h(r.version)} · ${r.executions} execuções · ${r.findings.length} divergências para revisão</p><p style="white-space:pre-wrap">${h(r.summary)}</p>
  ${r.findings
    .map(
      (f: JsonObject) => `<section><small>${h(f.id)} · ${h(f.state)}</small><h2>${h(f.title)}</h2>
      ${f.guide ? '<a class="guide" href="' + h(f.id) + '.html">Abrir guia de reprodução →</a>' : ''}<dl>${Object.entries(
        {
          steps: 'Reprodução e massa',
          expected: 'Esperado',
          source: 'Fonte',
          observed: 'Observado',
          alternative: 'Explicação alternativa',
          impact: 'Impacto',
          cause: 'Possível causa',
        },
      )
        .map(([k, t]) => (f[k] ? '<dt>' + t + '</dt><dd>' + h(f[k]) + '</dd>' : ''))
        .join('')}</dl>
  <a href="${f.run}/result.json">Evidências</a> · <a href="${f.run}/plan.json">Experimento</a></section>`,
    )
    .join('')}
  ${
    r.portfolio
      ? `<h2>Operações investigadas</h2>
  <p>${h(r.portfolio.verified)} de ${h(r.portfolio.total)} operações com verificações vinculadas.</p>
  <ul>${r.portfolio.operations.map((item: JsonObject) => '<li>' + h(item.name) + ' · ' + h(({ verified: 'verificada', probed: 'observada', unprobed: 'pendente' } as Record<string, string>)[item.status] ?? item.status) + '</li>').join('')}</ul>`
      : ''
  }
  ${
    r.flows
      ? `<h2>Efeitos das operações</h2>
  <p>${h(r.flows.observed)} de ${h(r.flows.total)} efeitos observados. Ainda há ${h(r.flows.unresolved)} com verificações pendentes.</p>
  ${r.flows.edges
    .map(
      (e: JsonObject) =>
        '<details><summary>' +
        h(e.risk) +
        ' · ' +
        h(e.from) +
        ' → ' +
        h(e.event) +
        ' → ' +
        h(e.to) +
        '</summary><ul>' +
        e.effects
          .map(
            (x: JsonObject) =>
              '<li>' +
              h(x.name) +
              ' · ' +
              (x.observed ? 'observado' : 'sem observação') +
              (x.unresolved ? ' · falta verificar' : '') +
              '</li>',
          )
          .join('') +
        '</ul></details>',
    )
    .join('')}`
      : ''
  }
  ${
    r.coverage?.length
      ? '<h2>O que foi verificado</h2><ul>' +
        r.coverage
          .map(
            (c: JsonObject) =>
              '<li>' +
              h(c.id) +
              ' · ' +
              h(c.title) +
              ' — ' +
              (c.evidence?.length
                ? c.evidence
                    .map(
                      (e: JsonObject) =>
                        h(e.run) +
                        ' passo ' +
                        h(e.step) +
                        (e.outcome === 'failed' ? ' (divergiu)' : ' (passou)'),
                    )
                    .join(', ')
                : 'sem asserção funcional atribuída') +
              '</li>',
          )
          .join('') +
        '</ul>'
      : ''
  }
  ${
    r.reviews?.length
      ? '<details><summary>Revisões e escolhas</summary>' +
        r.reviews
          .map(
            (v: JsonObject) =>
              '<p>' +
              h(v.id) +
              ' após ' +
              h(v.throughRun) +
              (v.automatic ? ' (automática)' : '') +
              ' · ' +
              h(v.next?.action ?? 'Sem sugestão') +
              '</p>' +
              (r.decisions ?? [])
                .filter((d: JsonObject) => d.review === v.id)
                .map(
                  (d: JsonObject) =>
                    '<p>' + h(d.appliedTo) + ' · ' + h(d.subject) + ' — ' + h(d.reason) + '</p>',
                )
                .join(''),
          )
          .join('') +
        '</details>'
      : ''
  }
  <h2>Limites</h2><ul>${r.limitations.map((v: string) => '<li>' + h(v) + '</li>').join('')}</ul>
  <details><summary>Hipóteses descartadas</summary>${r.discarded.map((v: string) => '<p>' + h(v) + '</p>').join('')}</details>
  <details><summary>Diário de execução</summary>${r.runs.map((e: JsonObject) => '<p><a href="' + e.id + '/plan.json">' + e.id + '</a> ' + h(e.statement) + ' · ' + h(e.status) + '</p>').join('')}</details>
  <small>${h(r.started)} — ${h(r.closed)}</small></html>`
}
