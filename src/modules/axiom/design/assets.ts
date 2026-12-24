import { readFileSync } from 'node:fs'

import { favicon } from './brand.js'

interface Asset {
  type: string
  cache: string
  read: () => Buffer | string
}

const font = (file: URL): Asset => ({
  type: 'font/woff2',
  cache: 'public, max-age=31536000, immutable',
  read: () => readFileSync(file),
})

/** The only paths served besides the page. No file name is ever built from a request. */
export const assets: ReadonlyMap<string, Asset> = new Map([
  ['/fonts/hanken-grotesk.woff2', font(new URL('./fonts/hanken-grotesk.woff2', import.meta.url))],
  ['/fonts/jetbrains-mono.woff2', font(new URL('./fonts/jetbrains-mono.woff2', import.meta.url))],
  [
    '/favicon.svg',
    { type: 'image/svg+xml; charset=utf-8', cache: 'no-store', read: () => favicon },
  ],
])
