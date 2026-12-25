import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Import a product module from the delivery being measured, which may not be this checkout. */
export const load = <Module>(root: string, path: string) =>
  import(pathToFileURL(join(root, path)).href) as Promise<Module>
