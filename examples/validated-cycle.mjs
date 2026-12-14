// Keep the original example command and module export for existing automation.
import { fileURLToPath } from 'node:url'
import { tsImport } from 'tsx/esm/api'

export const { demo } = await tsImport('./validated-cycle.ts', import.meta.url)
if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await demo(process.argv[2])))
}
