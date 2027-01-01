/*
 * Git for the investigator. The real program has options that write files, run others and read
 * outside of the repository, so AXIOM runs it and only lets reading through.
 */
import { gitResult } from './copies.js'

const verbs = new Set(
  'log show status diff grep blame ls-files ls-tree cat-file rev-parse rev-list merge-base describe'.split(
    ' ',
  ),
)
/** Options that write, run a program, read another file or wait for more input. */
const refusedOptions = [
  ...['output', 'ext-diff', 'textconv', 'filters', 'open-files-in-pager', 'show-signature'],
  ...['no-index', 'contents', 'file', 'ignore-revs-file', 'exclude-from', 'pathspec-from-file'],
  ...['stdin', 'batch', 'batch-check', 'batch-command'],
]
const longest = 28_000

const refusal = (arg: string) =>
  new Error(
    `O Git daqui só lê os repositórios da sala, e "${arg.slice(0, 80)}" faz outra coisa. Use log, show, diff, grep ou blame, com caminhos relativos ao repositório.`,
  )

/** Given a path outside of the repository, `git diff` compares any two files of the computer. */
const leaves = (path: string) =>
  /^(?:[\\/~]|[A-Za-z]:[\\/])/.test(path) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)

/** `-O` opens a program or reads a file, and `-f` reads one, also in the middle of `-nO`. */
function dangerous(verb: string, arg: string) {
  // What comes after these letters is the text to look for.
  const letters = (verb === 'grep' ? /^-[a-zA-Z]*?e/ : /^-[SGL]/).exec(arg)?.[0] ?? arg
  return letters.includes('O') || (verb === 'grep' && letters.includes('f'))
}

function refuses(verb: string, arg: string) {
  if (!arg.startsWith('-')) return verb === 'diff' && leaves(arg)
  if (!arg.startsWith('--')) return dangerous(verb, arg)
  // Git also accepts the beginning of a long name, so `--open` is the same as the whole one.
  const name = arg.slice(2).split('=', 1)[0]!
  return name !== '' && refusedOptions.some((it) => it.startsWith(name))
}

/** Run one reading command. The client hides most of a long answer, so it is cut here. */
export async function readGit(folder: string, [verb = '', ...args]: readonly string[]) {
  if (!verbs.has(verb)) throw refusal(verb)
  const bad = args.find((arg) => refuses(verb, arg))
  if (bad !== undefined) throw refusal(bad)
  const { code, stdout, stderr } = await gitResult(folder, verb, ...args)
  const text = stdout.toString('utf8').trimEnd()
  // Git ends with 1 when it looked and found nothing.
  if (code !== 0 && code !== 1) throw new Error(stderr.trim().slice(0, 600))
  if (text.length <= longest) return text || '(sem resultado)'
  const end = text.lastIndexOf('\n', longest)
  // One line may be longer than everything that fits.
  const shown = text.slice(0, end > 0 ? end : longest)
  const left = text.slice(shown.length).trim().split('\n').length
  return `${shown}\n… cortado aqui, com mais ${left} ${left > 1 ? 'linhas' : 'linha'}. Peça uma parte: um arquivo, um trecho ou menos commits.`
}
