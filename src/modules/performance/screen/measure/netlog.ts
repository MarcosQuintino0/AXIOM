/** Reads the DevTools protocol log of one navigation. Pure: no browser, no files. */

export interface LogEntry {
  method: string
  params: unknown
}

export interface NetRequest {
  url: string
  method: string
  /** Resource type as the browser names it: Document, Script, XHR, Fetch... */
  type: string
  /** Milliseconds since the request of the document. */
  start: number
  /** Response headers arrived. */
  headers: number | null
  end: number | null
  status: number | null
  bytes: number
  responseHeaders: Record<string, string>
  /** Served by the browser cache, with no trip to the server. */
  cached: boolean
  /** The connection broke, which is not the same as the page giving the call up. */
  failed?: true | undefined
}

interface Raw extends Omit<NetRequest, 'start' | 'headers' | 'end'> {
  start: number
  headers: number | null
  end: number | null
}

interface Params {
  requestId?: string
  timestamp?: number
  type?: string
  request?: { url: string; method: string }
  redirectResponse?: { status: number; encodedDataLength?: number }
  response?: {
    status: number
    headers?: Record<string, string>
    fromDiskCache?: boolean
  }
  encodedDataLength?: number
  canceled?: boolean
  errorText?: string
  blockedReason?: string
}

/** Cancelled by the page or blocked by the tool are not failures of the server. */
const broken = ({ canceled, errorText, blockedReason }: Params) =>
  !canceled && !blockedReason && errorText !== 'net::ERR_ABORTED'

const lower = (headers: Record<string, string> = {}) =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]))

class Reader {
  readonly done: Raw[] = []
  private readonly open = new Map<string, Raw>()

  begin(id: string, params: Params): void {
    const previous = this.open.get(id)
    if (previous && params.redirectResponse) {
      // A redirect keeps the request ID: the previous hop ends here.
      previous.status = params.redirectResponse.status
      previous.bytes = params.redirectResponse.encodedDataLength ?? 0
      previous.end = params.timestamp!
    }
    const entry: Raw = {
      url: params.request!.url,
      method: params.request!.method,
      type: params.type ?? previous?.type ?? 'Other',
      start: params.timestamp!,
      headers: null,
      end: null,
      status: null,
      bytes: 0,
      responseHeaders: {},
      cached: false,
    }
    this.open.set(id, entry)
    this.done.push(entry)
  }

  update(method: string, params: Params): void {
    const entry = this.open.get(params.requestId ?? '')
    if (!entry) return
    if (method === 'Network.requestServedFromCache') entry.cached = true
    if (method === 'Network.responseReceived') this.answer(entry, params)
    if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      entry.end = params.timestamp!
      entry.bytes = params.encodedDataLength ?? 0
    }
    if (method === 'Network.loadingFailed' && broken(params)) entry.failed = true
  }

  private answer(entry: Raw, params: Params): void {
    const response = params.response!
    entry.status = response.status
    entry.headers = params.timestamp!
    entry.responseHeaders = lower(response.headers)
    entry.type = params.type ?? entry.type
    if (response.fromDiskCache) entry.cached = true
  }
}

/** Requests of one navigation, timed from the request of the first document. */
export function readNetwork(log: readonly LogEntry[]): NetRequest[] {
  const reader = new Reader()
  for (const { method, params } of log) {
    // type rationale: Params has only the optional fields read from Network events.
    const data = params as Params
    if (method === 'Network.requestWillBeSent') reader.begin(data.requestId!, data)
    else reader.update(method, data)
  }
  const all = reader.done.filter((entry) => /^https?:/.test(entry.url))
  const zero = (all.find((entry) => entry.type === 'Document') ?? all[0])?.start ?? 0
  const at = (value: number | null) => (value === null ? null : Math.round((value - zero) * 1000))
  return all.map((entry) => ({
    ...entry,
    start: at(entry.start)!,
    headers: at(entry.headers),
    end: at(entry.end),
  }))
}
