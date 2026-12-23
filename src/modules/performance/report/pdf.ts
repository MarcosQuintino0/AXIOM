import type { Browser } from 'playwright'

import { esc } from './format.js'

/** Print a self-contained page to A4 with a page number footer. Network is blocked. */
export async function printPdf(
  browser: Browser,
  html: string,
  file: string,
  label: string,
): Promise<void> {
  const context = await browser.newContext({ javaScriptEnabled: false, offline: true })
  try {
    const page = await context.newPage()
    await page.setContent(html, { waitUntil: 'load' })
    await page.pdf({
      path: file,
      format: 'A4',
      printBackground: true,
      margin: { top: '13mm', bottom: '16mm', left: '15mm', right: '15mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;padding:0 15mm;font:8px sans-serif;color:#555;display:flex;justify-content:space-between"><span>${esc(label)}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`,
    })
  } finally {
    await context.close()
  }
}
