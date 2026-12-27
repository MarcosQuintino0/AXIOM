# Cobertura das mudanças

O relatório separa as linhas e decisões alteradas em `src/` das alterações
em `scripts/gates`, `coverage`, `engineering`, `generators`, `observatory` e
`scripts/integrar.ts`, além de `scripts/ci`. A raiz dos cinco diretórios de engenharia é `scripts/`.
O campo `engineering` tem totais próprios. A decisão geral exige aprovação dos
dois conjuntos aplicáveis, sem compensação de um pelo outro. A lista `review`
sinaliza arquivos com menos de 70% dos ramos alterados exercitados e destaca
amostras com menos de cinco ramos. Revise os casos concretos antes de concluir
que uma cobertura local baixa exige outro teste.
 As metas iniciais são **90% das linhas** e **85% dos ramos** do
conjunto alterado. O trabalho Linux do PR executa o modo estrito após a coleta.
Uma mudança mensurável abaixo de qualquer meta ou uma coleta indisponível
bloqueia a integração. O modo local padrão produz o relatório para diagnóstico.

Esses valores são limites de engenharia escolhidos após [um primeiro caso
pequeno](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/49215671717)
com 12/12 linhas e 6/6 ramos. O [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/actions/runs/49220475702)
mediu 712/774 linhas e 186/206 ramos após os ajustes de revisão. Nos
PRs 10 e 11 não houve diferença mensurável em `src/`. Confira o relatório do
SHA final de cada PR. Os exemplos de fronteira nos testes exercitam igualdade
exata e perdas independentes de linhas ou ramos. A cobertura mede execução.
A [integridade das asserções](integridade-testes.md) e o [piloto de mutação](mutacao.md)
avaliam aspectos diferentes dos testes.

## Como medir

Na CI cada parte reúne a cobertura bruta do V8 dos próprios processos em um arquivo, com a mesma fusão usada pelo c8. O trabalho Cobertura junta as partes e converte uma única vez (`npm run coverage:report`).

Use o mesmo checkout para compilar, executar e medir. Instale as dependências e
o Chromium conforme os [padrões de engenharia](padroes.md). Em um PR, defina
`QA_BASE_SHA` com o SHA da base do PR e garanta que esse commit exista no
checkout. Para uma comparação local com a origem da branch, use um dos comandos
abaixo após atualizar a referência da develop.

| Ambiente | Comando |
| --- | --- |
| PowerShell | `$env:QA_BASE_SHA = git merge-base HEAD origin/develop` |
| Bash | `export QA_BASE_SHA="$(git merge-base HEAD origin/develop)"` |

Para investigar uma lacuna local, meça somente o teste afetado. Substitua o arquivo do exemplo pelo caso que está verificando. A decisão de integração usa a cobertura da CI do PR.

```sh
npm run build
npx c8 --all --src src --include "src/**/*.ts" --include "src/**/*.mjs" --exclude-after-remap --reporter=json --reporter=text-summary node --import tsx --test tests/unit/form-signals.test.ts
node --import tsx scripts/check-coverage.ts
```

O c8 registra todos os arquivos selecionados, inclusive aqueles que nenhum
teste carregou. A opção `--exclude-after-remap` aplica o filtro depois de usar
os mapas de origem. Assim, a execução de `dist/cli.js` também pode contar para
`src/cli.ts`. O resumo do c8 considera todo o código selecionado. A última
etapa calcula a cobertura das mudanças.

Para conferir as metas sobre a coleta da CI do PR, rode
`node --import tsx scripts/check-coverage.ts --strict`. A entrada padrão é
`coverage/coverage-final.json`. Use `--input caminho/coverage-final.json`
para outra execução. Cada verificação substitui
`artifacts/engineering/coverage.json`. O JSON do c8 não comprova qual commit
gerou os contadores. Repita a coleta após editar o código e preserve o
resultado dos testes junto do relatório.

## Como interpretar

| Estado | Significado | Saída com `--strict` |
| --- | --- | --- |
| `passed` | Todas as métricas aplicáveis alcançaram as metas. | 0 |
| `below-target` | Uma ou ambas ficaram abaixo da meta. | 1 |
| `unavailable` | Falta uma base válida, o mapa está incompleto ou há um erro de leitura. Consulte `errors`. | 1 |
| `not-applicable` | Sem linhas novas mensuráveis, como em uma alteração só de documentação. | 0 |

Em modo de relatório, os quatro estados retornam zero. Falha da coleta,
dos testes ou da escrita do arquivo é um problema de execução separado.
Em `unavailable`, os totais podem ser parciais. Uma métrica sem denominador
aparece como `null`. A comparação usa a fração exata, antes da apresentação
com duas casas decimais.

- A base aceita um SHA de 7 a 40 dígitos hexadecimais. O Git precisa resolvê-lo
  para um commit único. O cálculo compara a base com os arquivos atuais,
  incluindo mudanças locais e novos arquivos ainda sem `git add`, salvo os
  ignorados pelo Git.
- Em adições, modificações ou renomeações, entram as linhas do lado novo da
  diferença. O relatório lista o caminho anterior das renomeações reconhecidas
  pelo Git. Remoções, renomeações sem adições e recursos como CSS aparecem
  respectivamente como `deleted`, `no-added-lines` e `asset`.
- Cada linha alterada de JavaScript ou TypeScript precisa de um registro do c8.
  Vale o maior contador entre instruções que começam na mesma linha. O c8 pode
  incluir comentários, espaços e declarações de tipo. Não subtraia esses itens
  manualmente. Arquivo de código ausente, binário ou linha sem mapeamento
  produz `unavailable`.
- Quando a linha de uma decisão muda, contam todos os seus ramos. Se apenas o
  início de um ramo muda, conta esse ramo. Cada um entra uma única vez.
  Inspecione `files[].measurement.lines.missed`, `lines.unmapped` e
  `branches.missed` para localizar lacunas.
- Um contador positivo mostra que o teste passou pela linha. Confirme que o
  teste verifica o resultado de negócio e falha quando a regra é violada.

Para conferir o cálculo em repositórios sintéticos e a leitura dos mapas do
build, rode `node --import tsx --test tests/contracts/diff-coverage.test.ts`.
