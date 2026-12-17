# 0007 · Execução em paralelo sem reduzir a suíte

Estado · Aceita · 2026-12-17

## Contexto

No PR 30 o job Linux levou 858 s. A suíte com cobertura consumiu 712 s e os controles estáticos, 88 s. Executar só uma fração dos casos retiraria evidências importantes. Recompilar a distribuição durante os testes pode invalidar o resultado.

## Decisão

Separar os controles estáticos dos testes em dois jobs por plataforma com o mesmo SHA, dependências travadas e pastas independentes. Exigir em conjunto Testes, Windows, Estática Linux, Estática Windows e Skills. Preservar a verificação independente dos perfis, o exemplo, o Chromium e a cobertura diferencial. Uma alteração nos nomes dos jobs precisa atualizar também o comando de integração e os testes de governança.

A [lista revisada](../../../quality/parallel-files.json) permite executar arquivos simultaneamente em processos isolados. Enumerar todos os arquivos do disco a cada rodada. Executar os demais um a um, antes dos elegíveis. Tratar falha de processo, ausência de casos, casos desativados e falhas funcionais como reprovação. Proibir repetição para escolher apenas resultados verdes. Manter separada a seleção experimental de impacto do [ADR 0006](0006-aprendizados.md).

## Consequências

A preparação das máquinas adicionais tem custo, medido pela soma dos tempos. O benefício depende da capacidade disponível. Só adotar concorrência nas plataformas qualificadas pelo [EXP-0005](../../../evals/experiments/EXP-0005.md). Novos arquivos permanecem em série até revisão dos recursos. Revisar cada alteração de isolamento, diretórios, servidores, dados ou dependências. Em regressão retirar o arquivo da lista ou voltar à execução em série. Manter os cinco controles mesmo em caso de reversão do executor.
