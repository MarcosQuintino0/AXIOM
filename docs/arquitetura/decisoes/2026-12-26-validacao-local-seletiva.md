# 2026-12-26-validacao-local-seletiva · Validação local seletiva da AXIOM

Estado · Aceita · 2026-12-26

## Contexto

O [plano de testes do PR](2026-12-25-ci-testes-da-mudanca.md) já identifica os testes afetados. Os guias ainda pediam a execução de toda a suíte localmente e deixavam em aberto quanto esperar após o merge.

## Decisão

Claude, Codex e colaboradores executam os testes afetados e `npm run antes-de-enviar` antes do push. Não executam a suíte completa da AXIOM localmente. A integração exige a revisão e todas as verificações obrigatórias da CI do PR na revisão atual. A CI mantém as regras de seleção e de ampliação do plano em caso de incerteza.

Após o merge, confirme o commit em `origin/develop`, informe o estado disponível em `developRun` e encerre sem aguardar a suíte completa da develop. Registre uma falha conhecida. Um estado pendente não equivale a sucesso.

## Consequências

A CI da develop mantém a cobertura integral e atualiza o mapa em segundo plano. Uma regressão fora da seleção pode aparecer após a entrega. A última execução completa concluída continua protegendo a próxima integração. Permanecem as avaliações específicas de produto, as regras de publicação e os controles do PR.

Impacto PATCH no processo de desenvolvimento. Os comandos, os workflows e o número da versão atual permanecem iguais.
