import { type Browser, chromium, type LaunchOptions } from 'playwright'

import { esc } from './format.js'

/** The browser of Playwright first, then the ones installed on the machine. */
const browsers: { nome: string; options: LaunchOptions }[] = [
  { nome: 'Chromium do Playwright', options: {} },
  { nome: 'Chrome', options: { channel: 'chrome' } },
  { nome: 'Edge', options: { channel: 'msedge' } },
]

/** Start a headless browser with a temporary profile; nothing is installed or downloaded. */
export async function launchBrowser(
  launch: (options: LaunchOptions) => Promise<Browser> = (options) => chromium.launch(options),
): Promise<Browser> {
  const failures: string[] = []
  for (const { nome, options } of browsers) {
    try {
      return await launch(options)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      failures.push(`${nome}: ${reason.split('\n')[0] ?? ''}`)
    }
  }
  throw new Error(
    `Nenhum navegador abriu para gerar o PDF. Instale o Chrome, o Edge ou o Chromium do Playwright.\n- ${failures.join('\n- ')}`,
  )
}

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
