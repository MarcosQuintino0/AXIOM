import { copyFileSync, cpSync, mkdirSync, readdirSync } from 'node:fs'

copyFileSync(
  new URL('../src/modules/guide/guide.css', import.meta.url),
  new URL('../dist/modules/guide/guide.css', import.meta.url),
)

// Package the data lifecycle, capture and authoring support as TypeScript for isolated projects.
for (const location of ['data', 'capture/runner', 'authoring/suite']) {
  const source = new URL('../src/modules/automation/api/' + location + '/', import.meta.url)
  const target = new URL('../dist/modules/automation/api/' + location + '/', import.meta.url)
  mkdirSync(target, { recursive: true })
  for (const file of readdirSync(source)) {
    if (/^[a-z][a-z0-9-]*\.ts$/u.test(file))
      copyFileSync(new URL(file, source), new URL(file, target))
  }
}

// The icons of the AXIOM panel are inside its code, so the package also carries their licence.
copyFileSync(
  new URL('../src/modules/axiom/design/lucide-license.txt', import.meta.url),
  new URL('../dist/modules/axiom/design/lucide-license.txt', import.meta.url),
)

// The AXIOM panel serves its own fonts, together with their licences.
{
  const source = new URL('../src/modules/axiom/design/fonts/', import.meta.url)
  const target = new URL('../dist/modules/axiom/design/fonts/', import.meta.url)
  mkdirSync(target, { recursive: true })
  for (const file of readdirSync(source)) copyFileSync(new URL(file, source), new URL(file, target))
}

// Web suite model and optional models, stored with a suffix so that this repository ignores them.
for (const location of ['suite', 'modelos']) {
  const path = 'modules/automation/web/' + location + '/'
  cpSync(new URL('../src/' + path, import.meta.url), new URL('../dist/' + path, import.meta.url), {
    recursive: true,
  })
}

// The skills of the investigator are plain text, so that a person can change them without code.
cpSync(
  new URL('../src/modules/axiom/investigate/skills/', import.meta.url),
  new URL('../dist/modules/axiom/investigate/skills/', import.meta.url),
  { recursive: true },
)
