/** Where the screen may go and write. */
export interface Targets {
  /** Origin of the screen. */
  origem: string
  local: boolean
  /** "POST /path" for the screen (and the local API), or "POST https://host/path". */
  permitir: readonly string[]
  /** Address of the local API. */
  api?: string
}

const SAME_MACHINE = new Set(['localhost', '127.0.0.1', '[::1]'])

/** The local API, also when it is written with another name of this machine. */
function isLocalApi(url: URL, api: string): boolean {
  const declared = new URL(api)
  return (
    url.origin === declared.origin ||
    (url.protocol === declared.protocol &&
      url.port === declared.port &&
      SAME_MACHINE.has(url.hostname) &&
      SAME_MACHINE.has(declared.hostname))
  )
}

/** True for the screen itself and, on a local run, for the API of the mission. */
export function isOwnOrigin(url: URL, targets: Targets): boolean {
  return url.origin === targets.origem || (!!targets.api && isLocalApi(url, targets.api))
}

/** A path is allowed on the own origins only; another host needs its full address. */
export function mayWrite(method: string, url: URL, targets: Targets): boolean {
  return targets.permitir.some((entry) => {
    const [allowed, target = ''] = entry.split(' ')
    if (allowed !== method) return false
    if (target.startsWith('/')) return isOwnOrigin(url, targets) && url.pathname === target
    const full = new URL(target)
    return url.origin === full.origin && url.pathname === full.pathname
  })
}
