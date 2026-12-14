import { copyFileSync } from 'node:fs'

copyFileSync(
  new URL('../src/modules/guide/guide.css', import.meta.url),
  new URL('../dist/modules/guide/guide.css', import.meta.url),
)
