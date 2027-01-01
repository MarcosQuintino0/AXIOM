/*
 * Proof of one recipe, without any agent: both versions come up, every person signs in and the
 * initial data comes back. Whoever writes a recipe runs this until it passes.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { equip, type EquipmentSettings } from './equipment.js'
import type { Recipe } from './recipe.js'
import type { Room, Source } from './room.js'

export interface RecipeProof {
  works: boolean
  /** What happened, in words for a person. */
  text: string
}
interface Proving {
  recipe: string
  sources: readonly Source[]
  /** Delivery to bring up with the version before it. The newest commit by default. */
  delivery?: string | undefined
}

const visit = ({ services: [main], people }: Recipe) => `// Cada pessoa entra e o sistema responde
export default async ({ pedir, ver }) => {
  for (const como of ${JSON.stringify([undefined, ...Object.keys(people)])}) {
    const { status } = await pedir(${JSON.stringify(`GET ${main?.ready ?? '/'}`)}, { como })
    ver((como ?? 'sem entrar') + ' recebe resposta', status < 400, true)
  }
}
`

/** The same visit from two clean starts. */
async function visits(room: Room, recipe: Recipe, folder: string) {
  writeFileSync(join(folder, 'trabalho', 'receita.mjs'), visit(recipe))
  const texts: string[] = []
  for (const turn of ['Primeira', 'Segunda']) {
    const text = await room.command('testar', ['trabalho/receita.mjs'])
    texts.push(`${turn} partida do estado inicial:\n${text}`)
    const result = room.results.get('receita')
    const runs = [result?.before, result?.after]
    const good = runs.every((ran) => ran && !ran.error && ran.checks.every((it) => it.passed))
    if (!good) return { works: false, text: texts.join('\n\n') }
  }
  return { works: true, text: texts.join('\n\n') }
}

/** Bring one product up as an investigation would. Nothing of it stays in the computer. */
export async function proveRecipe(
  { recipe, sources, delivery }: Proving,
  settings: EquipmentSettings = {},
): Promise<RecipeProof> {
  const output = mkdtempSync(join(tmpdir(), 'axiom-receita-'))
  const nothing = { knowledge: undefined, tickets: [], saved: join(output, 'guardados') }
  try {
    const equipment = await equip({ recipe, sources, output, ...nothing }, settings)
    try {
      const { room } = equipment
      if (!equipment.recipe) return { works: false, text: `Não há receita.json em ${recipe}.` }
      await room.open()
      const up = await room.command('ambiente', delivery ? [delivery] : [])
      if (up.startsWith('NÃO FUNCIONOU')) return { works: false, text: up }
      const { works, text } = await visits(room, equipment.recipe, equipment.folder)
      return { works, text: [up, text].join('\n\n') }
    } finally {
      await equipment.close()
    }
  } finally {
    rmSync(output, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
