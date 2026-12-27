import { plainLabel } from '../sprints-text.js'
import { openItem } from './browser.js'
import type { Collection } from './collect.js'
import { itemUrl } from './model.js'

/** Only current release links from the item's own details column, never the activity log. */
export async function readReleases({ context, target, limits, signal }: Collection) {
  const page = await context.newPage()
  try {
    await openItem(page, target, 'details', limits, signal)
    const links = page.locator(
      '.dtlLBdy .dtlLBoxFldData a.dtlLBoxData[data-zsqa-id$="_leftpanel_releaselink"]:visible',
    )
    await links.first().waitFor({ timeout: Math.min(limits.settleMs, 5000) })
    const prefix = `#P${target.projectNo}/releasedetails/`
    const rows = await links.evaluateAll((nodes) =>
      nodes.map((node) => ({
        href: node.getAttribute('href') ?? '',
        label: node.textContent ?? '',
      })),
    )
    if (page.url() !== itemUrl(target, 'details')) return []
    const labels = rows
      .filter(({ href }) => href.startsWith(prefix) && /^\d+$/.test(href.slice(prefix.length)))
      .map(({ label }) => plainLabel(label, 120))
      .filter(Boolean)
    return [...new Set(labels)]
  } catch {
    signal.throwIfAborted()
    return []
  } finally {
    await page.close()
  }
}
