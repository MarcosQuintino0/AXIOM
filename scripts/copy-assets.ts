import { copyFileSync, readdirSync } from 'node:fs'

copyFileSync(
  new URL('../src/modules/guide/guide.css', import.meta.url),
  new URL('../dist/modules/guide/guide.css', import.meta.url),
)

// Package the dependency-free data lifecycle as TypeScript for isolated Playwright projects.
for (const location of ['data', 'capture/runner']) {
  const source = new URL('../src/modules/automation/api/' + location + '/', import.meta.url)
  for (const file of readdirSync(source)) {
    if (/^[a-z][a-z0-9-]*\.ts$/u.test(file)) {
      copyFileSync(
        new URL(file, source),
        new URL('../dist/modules/automation/api/' + location + '/' + file, import.meta.url),
      )
    }
  }
}
