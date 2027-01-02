/** A test may keep its helpers in other files of the same folder. They always travel together. */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const imported = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g

/** The test and every file that it imports, the test first. */
export function filesOfTest(file: string) {
  const found = [file]
  // The list grows while it is read, because a helper may import another one.
  for (const path of found)
    for (const [, name = ''] of readFileSync(path, 'utf8').matchAll(imported)) {
      const helper = join(dirname(file), basename(name))
      if (!/^\.\/[\w.-]+\.mjs$/.test(name) || !existsSync(helper))
        throw new Error(
          `${basename(path)} importa "${name}". Um teste só importa arquivos .mjs da mesma pasta, como './apoio.mjs'.`,
        )
      if (!found.includes(helper)) found.push(helper)
    }
  return found
}

/** Everything that runs when the test runs. */
export const textOfTest = (file: string) =>
  filesOfTest(file)
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n')

/** Whether the test first leaves data in the previous version. It is read and never run. */
export const leavesOld = (source: string) =>
  /^\s*export\s+(?:const\s+antes\b|(?:async\s+)?function\s+antes\b)/m.test(source)

/** Copy the test with its helpers and return where the test is now. */
export function copyTest(file: string, folder: string, name = basename(file)) {
  const [, ...helpers] = filesOfTest(file)
  mkdirSync(folder, { recursive: true })
  for (const helper of helpers) copyFileSync(helper, join(folder, basename(helper)))
  const copy = join(folder, name)
  copyFileSync(file, copy)
  return copy
}
