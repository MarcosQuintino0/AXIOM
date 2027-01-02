/*
 * Proof of one recipe, without any agent: both versions come up, every person signs in and the
 * initial data comes back. Whoever writes a recipe runs this until it passes.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { remove } from './copies.js'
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

/** The restricted address must refuse a stranger, or else a wrong sign-in would also pass. */
const visit = ({
  services: [main],
  people,
  restricted,
}: Recipe) => `// Cada pessoa entra e o sistema responde
export default async ({ pedir, ver }) => {
  const aberto = await pedir(${JSON.stringify(`GET ${main?.ready ?? '/'}`)})
  ver('o sistema responde', aberto.status < 400, true)
  const privado = ${JSON.stringify(restricted && `GET ${restricted}`)}
  if (privado) ver('sem entrar, a rota privada recusa', (await pedir(privado)).status >= 300, true)
  for (const como of ${JSON.stringify(Object.keys(people))}) {
    const { status } = await pedir(privado, { como })
    ver(como + ' entra e recebe resposta', status < 300, true)
  }
}
`
const unproved =
  'A receita tem pessoas, mas não diz em "privado" um endereço que só responde a quem entrou. Sem ele não dá para provar que o login funciona.'

/** The same visit from two clean starts, and then once in each other setup of the recipe. */
async function visits(room: Room, recipe: Recipe, folder: string) {
  const file = join(folder, 'trabalho', 'receita.mjs')
  const turns = [
    ['Primeira partida do estado inicial', ''],
    ['Segunda partida do estado inicial', ''],
    ...Object.keys(recipe.setups).map((name) => [`Configuração ${name}`, name] as const),
  ] as const
  const texts: string[] = []
  for (const [turn, setup] of turns) {
    const chosen = setup && `export const configuracao = '${setup}'\n`
    writeFileSync(file, visit(recipe) + chosen)
    const text = await room.command('testar', ['trabalho/receita.mjs'])
    texts.push(`${turn}:\n${text}`)
    const result = room.results.get('receita')
    const runs = [result?.before, result?.after]
    // A setup that does not come up leaves the record of the turn before it.
    const ran = !text.startsWith('NÃO FUNCIONOU')
    const good = ran && runs.every((it) => it && !it.error && it.checks.every((ok) => ok.passed))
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
      const { people, restricted } = equipment.recipe
      if (Object.keys(people).length && !restricted) return { works: false, text: unproved }
      await room.open()
      const up = await room.command('ambiente', delivery ? [delivery] : [])
      if (up.startsWith('NÃO FUNCIONOU')) return { works: false, text: up }
      const { works, text } = await visits(room, equipment.recipe, equipment.folder)
      // The first part of the answer is for the investigator.
      const changes = up.split('\n\n').slice(1)
      return { works, text: [...changes, text].join('\n\n') }
    } finally {
      await equipment.close()
    }
  } finally {
    await remove(output)
  }
}
