import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { buildFeatureMap } from './model.js'
import { renderFeatures } from './view/index.js'

/** Invalidate the previous export before rebuilding. Verification never writes to disk. */
export function exportFeatures(root: string, verify = false) {
  const output = join(root, 'artifacts', 'observatory', 'funcionalidades.html')
  if (!verify) {
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(
      output,
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>QA Intelligence</title><h1>Mapa de funcionalidades indisponível</h1><p>Geração incompleta. Confira o terminal e execute npm run funcionalidades novamente.</p></html>',
    )
  }
  const report = renderFeatures(buildFeatureMap(root))
  if (!verify) writeFileSync(output, report)
  if (readFileSync(output, 'utf8') !== report)
    throw new Error('Outdated feature map. Run npm run funcionalidades.')
  return output
}
