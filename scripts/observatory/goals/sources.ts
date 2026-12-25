import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

// Reports are manually projected into the catalog. Review the corresponding counts and scope before updating a digest.
const reviewed = new Map([
  [
    'evals/baselines/operacao-20261219.md',
    'a43ed0221bd912f64cdceb73d728cb0809656f30a0c46d30b15fa9f92c2e6994',
  ],
  [
    'docs/arquitetura/decisoes/0043-releitura.md',
    'd3fea3046bdc515e86f99cefdb1c12a024aafff8093557dfdf85fdd69709debe',
  ],
  [
    'evals/baselines/busca-f31.md',
    'f0044ef7dc5ac4d8eb821f547f7e618e655b3d12cada31f81aaffb5b44332670',
  ],
  [
    'evals/baselines/busca-retomada.md',
    '784f8ab6126c0e0b7171ebe2176eaa337956991bf4c34583f07db510465c5801',
  ],
  [
    'evals/baselines/coordenacao-20261219.md',
    'ddfb6c49169b5f49e95912fe5fdb34daa836fa489e7b7daaa3f673681207ffa0',
  ],
  [
    'evals/baselines/investigacao-f3.md',
    '3bfbc159ebd417e14ba5cb8658f51d7982db2d660d62f3abd90cfae80e3f5759',
  ],
  [
    'evals/experiments/EXP-0010.md',
    '2d73db41e66c34826eac1559ffb008399c9875c2ae6033eef71fc5eb71b34444',
  ],
  [
    'evals/experiments/EXP-0014.md',
    '177b082f0863df21ea4721f005b4f39b7c51c5b64427cef694b39b23351bb1a2',
  ],
  [
    'evals/results/busca-f31.md',
    '0278f77335a9acbbbcc4c2ef9ca315d1489a89532e3a4eebe85cabe5d925541d',
  ],
  [
    'evals/results/coordenacao-20261219.md',
    '4199a5c0b6138b4b5560a11de3cc036b51731d848920ecdd6d46a73460a9fb67',
  ],
  [
    'docs/automacao-api-metricas.md',
    '7cf4381dbdfc43cfac2257bf2ddbe67c2e74c21af00480cf7ac94fba1857861f',
  ],
  [
    'docs/automacao-criterios.md',
    '1288215df55930d87099b300ff8d96adb36d028be7b59bb752fbc6dbfd5fc7c9',
  ],
  [
    'docs/criterios-excelencia.md',
    'd86516771e262dd3727490223192eba538a444b2b64c1d0ffde405550263bcfd',
  ],
  [
    'docs/engenharia/mutacao.md',
    '4902ee2298543d8eec9fa76dfc49c35649d97183b2530944a33b8f40002b92d5',
  ],
  ['docs/seguranca/escopo.md', 'fa26c546e6d64802a6cf7a9e705237cd51d6754b8096a392bcf6c77541fdca3a'],
  ['docs/validacao-v9.md', 'f75a2e9b5b0cf2a83749de9dd0f5222adeff9a557d342d2e88aac35edba24817'],
  [
    'evals/experiments/EXP-0009.md',
    '7345b3f9b97e9862098b57a97f89a617e3c5925f2aa2237c3cf018945222785e',
  ],
  [
    'evals/experiments/EXP-0012.md',
    '0d9f3ad9033fd51dae074c054a498038d3cc2fb0517f0de86f2b59fcc8e23d6c',
  ],
  [
    'evals/experiments/EXP-0013.md',
    'a59a93442eebfb7a690b4a1958f89b3dc87dcb01fcd96dbde5336b61b23db70e',
  ],
  [
    'evals/experiments/EXP-0015.md',
    '4632830b409aeedfec9de3067a6ed0f7c06a3edb8ebe5b1dc03dace2b58882a3',
  ],
  [
    'evals/observatory/history/v9-50.json',
    'dbceab4068429063a4d130454fa1e75c254a9fbdcbdbffdf8e674ebf03ba51fe',
  ],
  [
    'evals/results/automacao-20261216-21.md',
    '3fb4299d02c0494ef8b1521a9ddb5148eadfa90cce8dbf3db5d513bad31b1287',
  ],
  [
    'evals/results/automacao-20261216-24.md',
    'e05fc616b568c73f314453afae81fdfc3fcc1e0f76a9e7935d437edfc027d9cf',
  ],
  [
    'evals/results/busca-retomada.md',
    '9534d185e68939e3bc97fff7c53198c99a61a7c9244c118883d449652150c76a',
  ],
  [
    'evals/results/consulta-hibrida.md',
    '122ed35a2a920baaadc20f011d0f2fbf2b8bcae1e070f2bcdce716da6c3f573c',
  ],
  [
    'evals/results/investigacao-f3.md',
    'f586414a1fbfb58d3b281d8ba76e4f07a3249e0583e93ab30c6fffb95cacbb4c',
  ],
  ['evals/results/mutacao.md', '01cd197a5634c0df35d9b749b9248e6a0502e08b512d72b29c8949f4399983bb'],
  [
    'evals/results/operacao-20261219.md',
    '81fee8203bd15efe139a1ced404b8a0db7a8c3223e7f6862a060e5f779c6a0c2',
  ],
  [
    'evals/results/prontidao-20261219.md',
    '9e23ee2ac2a7c4b33db3c287c649bc003d08d55ae8d74dfbe607921b7e3a9701',
  ],
])

/** Trust only allowlisted public summaries whose reviewed text matches across checkout line endings. */
export function hasReviewedGoalSource(root: string, path: string): boolean {
  const expected = reviewed.get(path)
  if (!expected) return false
  const requested = join(root, path)
  if (!lstatSync(requested, { throwIfNoEntry: false })?.isFile()) return false
  const file = join(realpathSync(root), path)
  if (realpathSync(requested) !== file) return false
  const content = readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
  return createHash('sha256').update(content).digest('hex') === expected
}

const studies = {
  'EXP-0009': ['evals/baselines/operacao-20261219.md', 'evals/results/operacao-20261219.md'],
  'EXP-0010': [
    'evals/baselines/coordenacao-20261219.md',
    'evals/results/coordenacao-20261219.md',
    'docs/arquitetura/decisoes/0043-releitura.md',
  ],
  'EXP-0013': ['evals/baselines/investigacao-f3.md', 'evals/results/investigacao-f3.md'],
  'EXP-0014': ['evals/baselines/busca-f31.md', 'evals/results/busca-f31.md'],
  'EXP-0015': ['evals/baselines/busca-retomada.md', 'evals/results/busca-retomada.md'],
}

/** Identify studies with a missing or unreviewed protocol, baseline, outcome or adoption decision. */
export function unavailableStudies(root: string): string[] {
  return Object.entries(studies)
    .filter(([id, sources]) =>
      [`evals/experiments/${id}.md`, ...sources].some((path) => !hasReviewedGoalSource(root, path)),
    )
    .map(([id]) => id)
}
