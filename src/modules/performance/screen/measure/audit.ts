import type { PerfilDeTela } from '../../../../contracts/screen-measure.js'
import { lighthouseProfile } from '../profile.js'
import type { ImageArtifact } from './causes.js'
import type { TraceEvent } from './hot.js'
import type { Report } from './metrics.js'
import type { LogEntry } from './netlog.js'
import type { SourceMapArtifact } from './sources.js'
import type { Tab } from './tab.js'

/** What one Lighthouse run of the tab produced. */
export interface Run {
  report: Report
  log: LogEntry[]
  /** Trace events, kept only for the profiled visit. */
  trace: TraceEvent[]
  maps: SourceMapArtifact[]
  images: ImageArtifact[]
}

/** Screenshots of the screen would end up in the saved report; bf-cache calls the API twice. */
const SKIPPED = ['bf-cache', 'final-screenshot', 'screenshot-thumbnails']

/** What a comparison reads; computing the rest costs seconds in every visit. */
const METRIC_AUDITS = [
  'first-contentful-paint',
  'largest-contentful-paint',
  'total-blocking-time',
  'cumulative-layout-shift',
  'user-timings',
  'main-thread-tasks',
]

interface AuditSettings {
  profile: PerfilDeTela
  timeoutMs: number
  /** Sample the processor, to explain causes. */
  cpuProfile?: boolean | undefined
  /** Skip everything that only explains causes. */
  onlyMetrics?: boolean | undefined
}

/**
 * With real throttling Lighthouse waits 5,25 s of silence in every visit and no flag lowers it.
 * A comparison waits 3 s, the same for both versions: what arrives after a longer silence is left
 * out of its numbers. The full measurement keeps the original window.
 */
const COMPARISON_QUIET_MS = 3000
const QUIET_SETTINGS = [
  'pauseAfterFcpMs',
  'pauseAfterLoadMs',
  'networkQuietThresholdMs',
  'cpuQuietThresholdMs',
] as const

/** Run with the shorter window, restoring the shared setting whatever happens. */
async function withShortWindows<T>(short: boolean, task: () => Promise<T>): Promise<T> {
  if (!short) return task()
  const { nonSimulatedSettingsOverrides: windows } =
    await import('lighthouse/core/config/constants.js')
  const before = { ...windows }
  for (const name of QUIET_SETTINGS) windows[name] = COMPARISON_QUIET_MS
  try {
    return await task()
  } finally {
    Object.assign(windows, before)
  }
}

/** Visit the address once with Lighthouse, keeping the login and whatever the cache holds. */
export async function audit(
  tab: Tab,
  url: string,
  { profile, timeoutMs, cpuProfile = false, onlyMetrics = false }: AuditSettings,
): Promise<Run> {
  const { default: lighthouse } = await import('lighthouse')
  const run = () =>
    lighthouse(
      url,
      {
        ...(onlyMetrics ? { onlyAudits: METRIC_AUDITS } : { onlyCategories: ['performance'] }),
        disableStorageReset: true,
        disableFullPageScreenshot: true,
        skipAudits: SKIPPED,
        maxWaitForLoad: timeoutMs,
        output: 'json',
        ...(cpuProfile ? { additionalTraceCategories: 'disabled-by-default-v8.cpu_profiler' } : {}),
        logLevel: 'error',
        ...lighthouseProfile(profile),
      },
      undefined,
      tab.lighthousePage,
    )
  const result = await withShortWindows(onlyMetrics, run)
  if (!result) throw new Error('O Lighthouse não devolveu resultado para ' + url)
  // type rationale: only the fields declared by these interfaces are read from the artifacts.
  const artifacts = result.artifacts as unknown as {
    DevtoolsLog: LogEntry[]
    SourceMaps?: SourceMapArtifact[]
    ImageElements?: ImageArtifact[]
    Trace?: { traceEvents: TraceEvent[] }
  }
  return {
    // type rationale: Report declares only the audit fields that are read from the result.
    report: result.lhr as unknown as Report,
    log: artifacts.DevtoolsLog,
    trace: cpuProfile ? (artifacts.Trace?.traceEvents ?? []) : [],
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
