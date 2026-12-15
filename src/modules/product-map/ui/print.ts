import { chromium } from 'playwright'

/** Print the selected map locally in Chromium, using its self-contained print layout. */
export async function printProductMap(html: string): Promise<Buffer> {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true, javaScriptEnabled: false })
    await page.setContent(html)
    await page.locator('.initial details.group').evaluateAll((groups) => {
      for (const group of groups) group.setAttribute('open', '')
    })
    return await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      tagged: true,
      outline: true,
    })
  } finally {
    await browser.close()
  }
}
