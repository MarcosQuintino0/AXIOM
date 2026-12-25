# Preservação das asserções

O comando `npm run lint:integrity` mantém os [avisos de contagem](integridade.md)
e aplica uma segunda verificação aos arquivos executáveis `tests/**/*.test.ts`.
O relatório local fica em `artifacts/engineering/integrity.json`. Cada perda
sem justificativa válida bloqueia a integração, mesmo se outro teste crescer.

O controle também rejeita corpos de teste vazios e verificações diretas
entre expressões primitivas constantes, incluindo constantes locais simples.
Uma chamada de função pode continuar sem relação com a correção. Para cada
bug, registre no PR o comando, a revisão original, a falha esperada e o resultado
depois da correção. Preserve o [histórico de regressões](consolidacao.md).

## Como interpretar o relatório

| Campo | Leitura |
| --- | --- |
| `base` | SHA da comparação. A CI usa a base do PR. |
| `warnings` | Quedas de contagem no caminho original e justificativas registradas. |
| `moved` | Origem e destino de grupos movidos ou renomeados com o mesmo corpo e as mesmas verificações. |
| `losses` | Declarações removidas e assinaturas de asserções que desapareceram em cada grupo, incluindo repetições. |
| `replacements` | Arquivos executáveis com asserção específica nova no grupo e hash do arquivo inteiro. |
| `reviewed` | Justificativas aceitas pelo formato e vinculadas às perdas desta comparação. A equivalência funcional exige revisão independente. |
| `errors` | Bloqueios. Qualquer entrada encerra o comando com código 1. |

O agrupamento considera caminho e título, incluindo suítes. A comparação
conserva o método, os argumentos relevantes e o uso direto de `await` em
`rejects` e `doesNotReject`. Reordenar asserções no mesmo teste ou ajustar
apenas a mensagem de uma igualdade mantém a verificação. Trocar
`assert.equal(total, 220)` por `assert.ok(total)` permite o valor incorreto
240 e gera um bloqueio. Trocar 220 por outro valor também exige revisão.

Adicionar `await` à mesma chamada de `assert.rejects` ou `assert.doesNotReject`
preserva a verificação. Retirá-lo ou alterar o predicado exige revisão.
A comparação reserva as correspondências exatas antes de considerar melhorias.
Uma chamada aguardada não substitui duas chamadas anteriores.

O controle resolve o modo de igualdade pelos imports e aliases locais.
Com `node:assert/strict`, `equal` equivale a `strictEqual`. Trocar apenas o
import por `node:assert` perde o modo estrito em `equal`, `deepEqual`,
`notEqual` e `notDeepEqual`. Use os métodos estritos explícitos ou mantenha
o import estrito. A troca de modo exige revisão nos dois sentidos. Por exemplo,
o modo estrito aceita que o texto `'100'` seja diferente do número `100`.
No modo legado, `equal(-0, 0)` passa. Já `strictEqual(-0, 0)` falha.
Mudar apenas o alias sem alterar o modo efetivo preserva a assinatura.

Ao mover um teste, preserve seu corpo e mantenha o destino na suíte.
Cada grupo novo pode explicar uma única remoção. Um grupo que já existia,
um arquivo auxiliar ou um destino com menos asserções deixa a perda pendente.
O aviso de queda de contagem no arquivo antigo permanece para conferência.

## Quando uma mudança é intencional

Primeiro restaure toda verificação perdida por engano. Se a refatoração
alterou a forma da verificação, mostre como o substituto rejeita o mesmo
contraexemplo. Para cada perda intencional, inclua no PR uma entrada em um
arquivo próprio da entrega, `quality/integrity-reviews/<SHA-base>/<assunto>.json`.
Use o valor completo de `base` no nome da pasta e um assunto curto em minúsculas,
com hifens. Assim duas entregas na mesma base não editam o mesmo arquivo. O
verificador soma todos os arquivos da pasta. O formato anterior,
`quality/integrity-reviews/<SHA-base>.json`, continua sendo lido. O conteúdo é uma
lista JSON com estes campos em cada objeto.

| Campo | O que preencher |
| --- | --- |
| `id` | Copie o identificador da perda em `losses`. |
| `reason` | Explique o comportamento preservado e o contraexemplo coberto em pelo menos 20 caracteres. |
| `reference` | Número de chamado ou PR como `#42`, ou endereço HTTPS da discussão. |
| `replacement` | Caminho do teste substituto listado em `replacements`. |
| `replacementHash` | Hash correspondente ao caminho em `replacements`. O cálculo normaliza finais de linha. |

Execute o controle outra vez. Uma mudança no substituto invalida o hash.
IDs duplicados ou desconhecidos bloqueiam, também entre arquivos diferentes. Um
arquivo inválido ou estranho na pasta da base bloqueia. Uma nova base requer nova análise.
A justificativa trata somente a perda indicada. Continuam valendo as barreiras
de testes desativados, rascunhos e regressão obrigatória em correções.

## Limites

A análise sintática pode exigir justificativa até para uma asserção mais
forte. Também pode deixar passar alterações em dados de entrada, condições de
execução, auxiliares externos e expressões dinâmicas. Títulos repetidos formam
um grupo. A ferramenta confere os vínculos da justificativa sem consultar a
discussão externa. A revisão do PR precisa verificar a equivalência de cobertura.

A [comparação](../../scripts/gates/integrity-loss.ts) é aplicada pelo
[comando](../../scripts/check-integrity.ts). Para exercer o controle com
[casos sintéticos](../../tests/contracts/integrity.test.ts), execute na raiz do projeto.

```sh
node --import tsx --test --test-concurrency=1 tests/contracts/integrity.test.ts
```
