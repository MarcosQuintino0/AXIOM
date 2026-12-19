# 0042 · Detecção demonstrada sobre o ciclo de cobertura

Estado · Aceita · 2026-12-19

## Contexto

O [ciclo de cobertura](0030-ciclo-cobertura.md) decide se um par de provas cobre um achado. Faltava distinguir um teste sugerido, um teste preventivo e uma detecção demonstrada. Também faltava retirar o crédito quando a entrega muda e mostrar cada tentativa com a sua causa. Os relatórios Playwright geram checkpoints para a linha de base e o controle anterior, que o ciclo recusa como `foreign-test`. Criar outro gerador de testes ou outro julgamento de provas duplicaria regras já cobertas.

## Decisão

A [detecção demonstrada](../../deteccao-demonstrada.md) é uma camada fina sobre `resolveCoverage`. `assessDetection` devolve `suggestion`, `preventive`, `demonstrated` ou `revoked`. O estado `demonstrated` exige `covered` e um par cuja prova corrigida seja da entrega em avaliação. O estado `revoked` aparece quando a mudança de entrega ou a retirada de uma prova desfaz um `covered`. Cada tentativa recebe uma causa recalculada do trace (`expected-failure`, `preparation-failure`, `wrong-reason`, `passed-with-control`, `passed-without-control` ou `not-executed`). As tentativas de provas revogadas continuam listadas.

`detectionProof` projeta um manifesto importado nos checkpoints `[effect, control]` do vínculo. Ela só aceita leituras anteriores à ação e os mesmos literais. A amostra Cypress é convertida para o formato do Playwright e reutiliza o mesmo adaptador, com limites declarados. `coverage.ts` passa a exportar `matrixOf`, `readProof` e os tipos `Cell` e `ProofRead`, sem mudar o comportamento.

## Consequências

A mudança adiciona funções de biblioteca sem alterar a CLI, o guia, o Forensics ou o contrato do ledger (MINOR). A entrega em avaliação é um dado do chamador. A projeção gera novos bytes, então o SHA da prova não identifica o relatório original. A amostra Cypress não é o formato do reporter. Uma integração real com o Cypress exige outra decisão. Reavaliar quando houver mais de um efeito ou controle por critério, ou quando a entrega implantada puder ser verificada.

A decisão limita-se à biblioteca experimental. A operação padrão não importa esta estratégia. Ativação automática exige medição separada.
