# 2026-12-25-ci-em-partes · CI em partes conforme a mudança

Estado · Substituída · 2026-12-25

Substituída por [Cada PR roda os testes ligados à mudança](2026-12-25-ci-testes-da-mudanca.md), que mantém as partes, a cobertura e a aprovação única. O texto abaixo é histórico.

Substitui o [ADR 0007](0007-paralelismo.md).

## Contexto

A integração esperava cerca de 18 minutos, inclusive para mudar um texto. Várias tarefas andam ao mesmo tempo e o plano gratuito limita a 20 os trabalhos simultâneos.

## Decisão

Um plano lê os arquivos alterados e escolhe o que rodar, conforme a [tabela da política de qualidade](../../governanca/qualidade.md#como-a-ci-decide-o-que-rodar). O script do plano vem da base do PR. Na dúvida, roda tudo.

A suíte é dividida em 6 a 8 partes, conforme a duração medida. Cada workflow termina em uma única aprovação, `Aprovação` e `Aprovação Windows`, que substituem a exigência conjunta de Testes, Windows, Estática Linux, Estática Windows e Skills. A aprovação falha se um trabalho exigido não passar ou se algum arquivo de teste não rodar exatamente uma vez.

A cobertura de cada parte é apenas filtrada, um arquivo por processo. Só o c8 junta, uma vez, porque juntar duas vezes inventa ramos cobertos.

Depois do merge, a develop roda só o Linux completo. O comando de integração exige que o PR contenha a develop atual, então a árvore integrada é a que os dois sistemas já testaram.

O comando de integração só considera substituída uma execução do mesmo arquivo de workflow. Mudança em workflows, gates ou no próprio comando exige `--confirmar-gates`.

A distribuição dentro de cada parte segue [Testes simultâneos por padrão](2026-12-25-testes-simultaneos.md). Continuam valendo do ADR 0007: nenhuma repetição para escolher um resultado verde e o diretório temporário próprio de cada execução.

## Consequências

A espera cai para poucos minutos, ao custo de mais máquinas por execução. Um merge feito fora do comando, sem a branch em dia, só é conferido no Linux depois de integrado. Um teste novo que leia documentos precisa entrar em `quality/text-tests.json`, e a aprovação acusa a falta.
