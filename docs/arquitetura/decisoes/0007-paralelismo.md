# 0007 · Execução em paralelo sem reduzir a suíte

Estado · Substituída · 2026-12-17

Substituída por [CI em partes conforme a mudança](2026-12-25-ci-em-partes.md) e [Testes simultâneos por padrão](2026-12-25-testes-simultaneos.md). O texto abaixo é histórico.

## Contexto

No PR 30 o job Linux levou 858 s. A suíte com cobertura consumiu 712 s e os controles estáticos, 88 s. Executar só uma fração dos casos retiraria evidências importantes. Recompilar a distribuição durante os testes pode invalidar o resultado.

## Decisão

Separar os controles estáticos dos testes em dois jobs por plataforma com o mesmo SHA, dependências travadas e pastas independentes. Exigir em conjunto Testes, Windows, Estática Linux, Estática Windows e Skills. Preservar a verificação independente dos perfis, o exemplo, o Chromium e a cobertura diferencial. Uma alteração nos nomes dos jobs precisa atualizar também o comando de integração e os testes de governança.

Uma lista revisada permite executar arquivos simultaneamente em processos isolados. Enumerar todos os arquivos do disco a cada rodada. Executar os demais um a um, antes dos elegíveis. No executor auditado, reprovar falha de processo, ausência de casos, casos desativados e falhas funcionais. O comando serial nativo preserva o comportamento do Node. O controle de integridade continua obrigatório nos dois modos. Proibir repetição para escolher apenas resultados verdes. Manter separada a seleção experimental de impacto do [ADR 0006](0006-aprendizados.md).

A [avaliação da suíte](../../../evals/results/engenharia-suite-20261217.md) separa a adoção por sistema. Limitar a configuração de duas vagas ao passo Linux com cobertura. No Windows e em `npm test` local, manter uma vaga por padrão.

## Consequências

Cada execução cria um diretório temporário próprio. Conferir a identidade antes da remoção, inclusive após erro ou interrupção cooperativa. Encerrar o lançador à força pode impedir a limpeza. Não remova diretórios antigos sem comprovar a origem.

A preparação das máquinas adicionais tem custo, medido pela soma dos tempos. O benefício depende da capacidade disponível. Só adotar concorrência nas plataformas qualificadas pelo [EXP-0005](../../../evals/experiments/EXP-0005.md). Novos arquivos permanecem em série até revisão dos recursos. Revisar cada alteração de isolamento, diretórios, servidores, dados ou dependências. Em regressão retirar o arquivo da lista ou voltar à execução em série. Manter os cinco controles mesmo em caso de reversão do executor.
