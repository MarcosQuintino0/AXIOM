import { joinContinuations } from './poc-shell.js'

/** Quote text for a POSIX shell inside single quotes. */
export function shQuote(text: string): string {
  return "'" + text.replaceAll("'", "'\\''") + "'"
}

/** The lines of a restoration, without list bullets, with `\` continuations joined. */
export function restoreLines(text: string): string[] {
  return joinContinuations(text)
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
}

/** A restoration line the proof script may run: a curl to the system under test. */
export function isRestoreCommand(line: string): boolean {
  return /^curl(?:\.exe)?\s/i.test(line)
}

const GLOB = /[[{]/

/** Add -g to curl commands whose address has [ or { so curl does not expand them. */
export function ensureGlobOff(command: string): string {
  return command
    .split('\n')
    .map((line) => {
      const plain = line.replace(/\$\{[^}]*\}/g, '').replace(/\[[0-9a-fA-F:.]+\]/g, '')
      if (!GLOB.test(plain) || /\s(?:-[a-zA-Z]*g|--globoff)\b/.test(line)) return line
      return line.replace(/\bcurl(?:\.exe)?(?=\s)/g, (found) => found + ' -g')
    })
    .join('\n')
}

/** The declared file a step names with --pedido or --roteiro. */
export function declaredFile<T extends { nome: string }>(
  command: string,
  option: string,
  files: readonly T[],
): T | undefined {
  const name = new RegExp('--' + option + '[ =]+["\']?([\\w./\\\\-]+)').exec(command)?.[1]
  return files.find(
    (file) => name && file.nome.replaceAll('\\', '/').endsWith(name.replace(/^\.\//, '')),
  )
}
