import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { Browser } from 'playwright'

import type { Comparacao, Rodada } from '../../../contracts/performance.js'
import { esc, ms, num, percent } from './format.js'
import type { ReportModel } from './model.js'
import { document, paperStyle } from './style.js'

const style = `${paperStyle}
body{width:760px;padding:18px 20px;font-size:13px}
h1{font-size:16px}
.escala td:nth-child(3){width:55%}
.barra{display:block;height:11px;border-radius:0 4px 4px 0}
pre{font-size:11px}`

/** Largest time of the comparison, so both versions share the same scale. */
function scaleOf(comparison: Comparacao): number {
  return Math.max(
    ...comparison.pares.flatMap((pair) => [pair.original.p99_ms, pair.alterada.p99_ms]),
    1,
  )
}

function view(round: Rodada, kind: 'antes' | 'depois', scale: number, log: string): string {
  const time = (name: string, value: number) =>
    `<tr><td>${name}</td><td class="num">${ms(value)}</td><td><span class="barra chave ${kind}" style="width:${Math.min(100, (value / scale) * 100)}%"></span></td></tr>`
  const facts = `${num(round.respostas)} respostas · ${num(round.requisicoes_por_segundo)} por segundo · erros ${percent(round.erros_percentual)} · conferências ${percent(round.conferencias_percentual)} · descartadas ${num(round.descartadas)}`
  return `<h1>Execução registrada (${kind}): ${esc(round.id)}</h1>
<p>Versão ${esc(round.versao)} · início ${esc(new Date(round.inicio).toLocaleString('pt-BR'))}<br>${facts}</p>
<table class="escala"><tbody>${time('mediana', round.mediana_ms)}${time('p95', round.p95_ms)}${time('p99', round.p99_ms)}</tbody></table>
<p class="suave">Linhas do log do k6, copiadas sem alteração:</p>
<pre>${esc(log)}</pre>
<p class="suave">Imagem gerada pelo relatório a partir de ${esc(round.log)} e ${esc(round.resumo)}. Não é a tela de outra ferramenta. A escala das barras é a mesma no antes e no depois.</p>`
}

export interface Capture {
  /** Relative to the `chamados` folder. */
  file: string
  dataUri: string
}

/** One PNG per recorded round of a comparison, keyed by the round log path. */
export async function captureRounds(
  browser: Browser,
  model: ReportModel,
  comparison: Comparacao,
  folder: string,
): Promise<Map<string, Capture>> {
  await mkdir(path.join(folder, 'imagens'), { recursive: true })
  const page = await browser.newPage({ viewport: { width: 760, height: 400 } })
  const captures = new Map<string, Capture>()
  const scale = scaleOf(comparison)
  try {
    for (const [index, pair] of comparison.pares.entries()) {
      for (const [kind, round] of [
        ['antes', pair.original],
        ['depois', pair.alterada],
      ] as const) {
        const body = view(round, kind, scale, model.logs.get(round.log) ?? '')
        await page.setContent(document('Execução registrada', style, body))
        const png = await page.screenshot({ fullPage: true })
        const file = `imagens/${comparison.id}-par${index + 1}-${kind}.png`
        await writeFile(path.join(folder, file), png)
        captures.set(round.log, {
          file,
          dataUri: `data:image/png;base64,${png.toString('base64')}`,
        })
      }
    }
  } finally {
    await page.close()
  }
  return captures
}
