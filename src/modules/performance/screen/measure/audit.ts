import type { PerfilDeTela } from '../../../../contracts/screen-measure.js'
import { lighthouseProfile } from '../profile.js'
import type { ImageArtifact } from './causes.js'
import type { Report } from './metrics.js'
import type { LogEntry } from './netlog.js'
import type { SourceMapArtifact } from './sources.js'
import type { Tab } from './tab.js'

/** What one Lighthouse run of the tab produced. */
export interface Run {
  report: Report
  log: LogEntry[]
  maps: SourceMapArtifact[]
  images: ImageArtifact[]
}

/** Screenshots of the screen would end up in the saved report; bf-cache calls the API twice. */
const SKIPPED = ['bf-cache', 'final-screenshot', 'screenshot-thumbnails']

/** Visit the address once with Lighthouse, keeping the login and whatever the cache holds. */
export async function audit(
  tab: Tab,
  url: string,
  profile: PerfilDeTela,
  timeoutMs: number,
): Promise<Run> {
  const { default: lighthouse } = await import('lighthouse')
  const result = await lighthouse(
    url,
    {
      onlyCategories: ['performance'],
      disableStorageReset: true,
      disableFullPageScreenshot: true,
      skipAudits: SKIPPED,
      maxWaitForLoad: timeoutMs,
      output: 'json',
      logLevel: 'error',
      ...lighthouseProfile(profile),
    },
    undefined,
    tab.lighthousePage,
  )
  if (!result) throw new Error('O Lighthouse não devolveu resultado para ' + url)
  // type rationale: only the fields declared by these interfaces are read from the artifacts.
  const artifacts = result.artifacts as unknown as {
    DevtoolsLog: LogEntry[]
    SourceMaps?: SourceMapArtifact[]
    ImageElements?: ImageArtifact[]
  }
  return {
    report: result.lhr as unknown as Report,
    log: artifacts.DevtoolsLog,
    maps: artifacts.SourceMaps ?? [],
    images: artifacts.ImageElements ?? [],
  }
}

/** Empty the HTTP cache of the browser; cookies and web storage, so the login, are kept. */
export async function clearCache(tab: Tab): Promise<void> {
  const session = await tab.page.context().newCDPSession(tab.page)
  await session.send('Network.enable')
  await session.send('Network.clearBrowserCache')
  await session.detach()
}
