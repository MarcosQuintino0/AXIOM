import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Contracts } from './contracts.js'
import { exampleText } from './examples.js'
import { usage } from './usage.js'

export const referencePath = 'docs/engenharia/referencia-cli.md'

/** Compare line endings portably while rejecting all other drift. */
export function verifyReference(root: string, expected: string) {
  if (readFileSync(join(root, referencePath), 'utf8').replaceAll('\r\n', '\n') !== expected)
    throw new Error('Outdated ' + referencePath + '. Run npm run docs:generate.')
}

function table(entries: string[]) {
  const lines = ['| Comando e argumentos | Finalidade |', '| --- | --- |']
  for (const name of entries.toSorted()) {
    const row = usage[name]
    if (!row) throw new Error('Missing usage for ' + name)
    const [parameters, description] = row
    lines.push(
      '| `qa ' + [name, parameters].filter(Boolean).join(' ') + '` | ' + description + ' |',
    )
  }
  return lines.join('\n')
}

/** Combine the implementation inventory with operator guidance. Reject orphaned documentation. */
export function reference(contracts: Contracts) {
  const stale = Object.keys(usage).filter((name) => !contracts.commands.has(name))
  if (stale.length) throw new Error('Obsolete command descriptions: ' + stale.join(', '))
  const { manifest, regression, standalone, workspace } = contracts
  return (
    [
      '# Referência da CLI do QA Intelligence',
      'Gerada a partir dos despachantes da CLI e do contrato de regressão. Use `npm run docs:generate` para atualizar esta página e `npm run docs:check` para conferir a cópia versionada. As descrições dos argumentos ficam em `scripts/documentation/usage.ts`.',
      '## Como chamar',
      'Use `qa` na instalação ou `node src/cli.mjs` após `npm run build` no checkout. Informe `--root PASTA` antes do comando. Essa opção muda a raiz da missão. Caminhos de arquivos JSON passados como argumento são relativos ao diretório de trabalho. Os colchetes indicam argumentos opcionais. E1 e F1 representam identificadores existentes.',
      '## Comandos fora de uma missão',
      table(standalone),
      '## Comandos de sessão',
      'Use uma [missão local autorizada](../laboratorio.md) com dados sintéticos e área de QA separada. Alguns comandos exigem uma sessão fechada ou evidência anterior. Consulte o [protocolo](../../skills/qa-investigar/references/protocolo.md), as [ações](../experiments.md) e o [ciclo de um achado](../ciclo.md).',
      table(workspace),
      '## Contrato público de regressão',
      'A exportação `' +
        manifest.name +
        '/regression` expõe `runRegression`. A entrada `RegressionInput` tem estes campos.',
      regression.map((item) => '- `' + item + '`').join('\n'),
      '## Exemplo verificável',
      exampleText(),
      '## Escopo experimental',
      'As [propostas experimentais](../governanca/experimentos.md) e os [planos futuros](../planos-futuros/excelencia.md) não garantem funcionalidades disponíveis. Os comandos learn e evaluate registram propostas e seus pares avaliados. A inclusão de uma proposta exige evidência e revisão.',
      'O controle executa somente o exemplo acima. Nas demais páginas, confere referências locais, nomes de comandos explícitos e sintaxe dos blocos JSON. Links externos, execução de serviços e a validade das hipóteses de investigação ficam fora desta verificação.',
    ].join('\n\n') + '\n'
  )
}
