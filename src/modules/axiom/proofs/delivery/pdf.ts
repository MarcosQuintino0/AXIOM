/* The printed report. Chromium runs offline, without scripts, over a self-contained page. */
import { chromium } from 'playwright'

import { esc } from '../../design/html.js'
import { type Block, ink, type ReportDocument } from './document.js'
import { printColors } from './tokens.js'

const timeout = 30_000

const tones = Object.entries(ink)
  .map(([tone, { text, surface }]) => `.${tone}{color:#${text};background:#${surface}}`)
  .join('')
const css = `*{box-sizing:border-box}body{margin:0;color:#${printColors.body};font:10.5pt/1.5 "Segoe UI",Calibri,Arial,sans-serif}
h1{margin:0 0 4px;font-size:21pt;line-height:1.2}.sub{margin:0 0 18px;color:#${printColors.caption}}
h2{margin:22px 0 8px;color:#${printColors.heading};font-size:15pt;break-after:avoid}h3{margin:16px 0 6px;font-size:12pt;break-after:avoid}
p{margin:0 0 8px;white-space:pre-wrap;overflow-wrap:anywhere}ul,ol{margin:0 0 10px;padding-left:20px}li{margin-bottom:3px;overflow-wrap:anywhere}
table{width:100%;margin:0 0 12px;border-collapse:collapse;table-layout:fixed}th,td{padding:6px 9px;border:1px solid #${printColors.border};text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}
th{width:27%;color:#${printColors.label};background:#${printColors.tint};font-weight:600}tr{break-inside:avoid}
.notice{padding:9px 12px;border-radius:6px;font-weight:600;break-inside:avoid;break-after:avoid}${tones}
figure{margin:0 0 14px;break-inside:avoid}img{display:block;max-width:100%;max-height:175mm;border:1px solid #${printColors.border};border-radius:6px}
figcaption{margin-top:5px;color:#${printColors.caption};font-size:9pt}.page{break-after:page}`

function blockHtml(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `<h${block.level + 1}>${esc(block.text)}</h${block.level + 1}>`
    case 'text':
      return `<p>${esc(block.text)}</p>`
    case 'notice':
      return `<p class="notice ${block.tone}">${esc(block.text)}</p>`
    case 'page':
      return '<div class="page"></div>'
    case 'facts': {
      const rows = block.rows.map(
        ([label, value]) => `<tr><th scope="row">${esc(label)}</th><td>${esc(value)}</td></tr>`,
      )
      return `<table>${rows.join('')}</table>`
    }
    case 'list': {
      const tag = block.numbered ? 'ol' : 'ul'
      return `<${tag}>${block.items.map((item) => `<li>${esc(item)}</li>`).join('')}</${tag}>`
    }
    case 'picture': {
      const { mime, body } = block.picture
      const source = `data:${mime};base64,${body.toString('base64')}`
      return `<figure><img src="${source}" alt="${esc(block.caption)}"><figcaption>${esc(block.caption)}</figcaption></figure>`
    }
  }
}

/** A page that loads nothing: pictures are inside it and any other address is refused. */
export function reportHtml(report: ReportDocument): string {
  const policy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>${esc(report.title)}</title><style>${css}</style></head><body><h1>${esc(report.title)}</h1><p class="sub">${esc(report.subtitle)}</p>${report.blocks.map(blockHtml).join('')}</body></html>`
}

async function print(report: ReportDocument): Promise<Buffer> {
  const browser = await chromium.launch({ timeout })
  try {
    const context = await browser.newContext({ offline: true, javaScriptEnabled: false })
    await context.route(/^(?!data:)/, (route) => route.abort())
    const page = await context.newPage()
    await page.setContent(reportHtml(report), { timeout, waitUntil: 'load' })
    const small = `width:100%;padding:0 15mm;color:#${printColors.caption};font:8px Arial`
    return await page.pdf({
      format: 'A4',
      margin: { top: '16mm', right: '15mm', bottom: '18mm', left: '15mm' },
      printBackground: true,
      tagged: true,
      outline: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="${small};display:flex;justify-content:space-between"><span>${esc(report.title)}</span><span><span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`,
    })
  } finally {
    await browser.close()
  }
}

let last: Promise<unknown> = Promise.resolve()

/** Print the report as PDF. One browser at a time keeps the memory bounded. */
export function pdfOf(report: ReportDocument): Promise<Buffer> {
  const work = last.then(() => print(report))
  last = work.catch(() => undefined)
  return work
}
