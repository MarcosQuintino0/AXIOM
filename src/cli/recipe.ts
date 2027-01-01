/** Prove the recipe of one registered product: `npm run axiom:receita -- PRODUTO [COMMIT]`. */
import { join } from 'node:path'

import { dataHome } from '../core/shared/data-home.js'
import { proveRecipe } from '../modules/axiom/investigate/prove.js'
import { recipeFolder } from '../modules/axiom/investigate/recipe.js'
import { Registry } from '../modules/axiom/products.js'

const [id = '', delivery] = process.argv.slice(2)
const folder = process.env.AXIOM_HOME || join(dataHome(), 'axiom')
const registry = new Registry(folder)
const product = registry.find(id)
if (product) {
  const sources = product.repositories.filter((it) => it.role === 'product' && it.folder)
  const recipe = recipeFolder(folder, id)
  const { works, text } = await proveRecipe(
    { recipe, sources, delivery },
    { onProgress: (line) => console.log(line) },
  )
  console.log(`\n${text}\n`)
  console.log(works ? 'A receita funciona.' : 'A receita ainda não funciona.')
  process.exitCode = works ? 0 : 1
} else {
  const names = registry.list().map((it) => it.id)
  console.error(`Informe um produto cadastrado: ${names.join(', ') || 'nenhum ainda'}.`)
  process.exitCode = 2
}
