# 0033 · Adaptadores locais de Playwright e Zoho Sprints

Estado · Aceita · 2026-12-18

## Contexto

O Forensics só aceitava manifestos próprios e o formato sintético de CI ([0030](0030-ciclo-cobertura.md)). Relatórios JSON do Playwright e exportações do Zoho Sprints precisavam ser convertidos à mão, o que permitia inventar operandos, misturar tentativas e promover pedidos a regras. Ler da rede ou de arquivos de anexo foi descartado. Os dois adaptadores recebem um valor já carregado e não executam nada.

## Decisão

`normalizePlaywright(report, expected)`, em `src/modules/automation/diagnostics/playwright.ts`, converte um relatório JSON real (`suites`/`specs`/`tests`/`results`/`retry`/`attachments`) num `ForensicsInput`. A identidade esperada (organização, produto, versão, execução e referência do critério) vem do chamador, nunca do relatório. Cada relatório tem exatamente um spec e um projeto. Cada entrada de `tests[]` é uma repetição e cada `retry` é uma tentativa. As tentativas declaradas vão de 0 à maior tentativa relatada, de modo que uma tentativa ausente fica sem resolução. A ordem de `retry` é verificada. Tentativas repetidas viram rastros duplicados ou conflitantes na reconciliação existente. A evidência vem só de anexos `qa-observation` com corpo JSON em base64. O valor esperado de cada observação vira o ponto de verificação, e valores rivais para o mesmo sujeito encerram a leitura com erro. Observação ausente, `actual: null`, controle incompleto ou alterado, critério, projeto ou identidade divergente geram um rastro sem eventos ou inválido. O resultado é inconclusivo. O status do Playwright continua independente, e a contradição com a observação torna o rastro inválido.

`importSprints(root, scope, source, payload)`, em `src/context/knowledge/sprints.ts`, lê um envelope `zoho-sprints-export` com organização, produto, versão, dia, `id` e `revision`, e uma projeção sintética de `items` baseada em `src/context/zoho.ts`. O operador remove campos extras e pode acrescentar a proposta local `requirement`. Cada item vira uma proposta `ticket` com ID `sprints:<export>:<item>:r<revisão>`, sem reutilizar o espaço `zoho:` do Desk. O histórico é cumulativo e idempotente. Uma revisão não pode ser reescrita. Leitura ausente ou status diferente de `success` marca a fonte como indisponível e preserva o histórico. Valores rivais aparecem como conflito, e nenhuma proposta vira regra sem decisão revisada.

## Consequências

A adição é compatível (MINOR). `tickets.ts` passa a exportar `plain`, `logEntry` e `TicketSyncLog` sem mudar o comportamento. A CLI e a rota antiga não mudam. O consumidor precisa habilitar a leitura explicitamente. Os testes `tests/unit/playwright-import.test.ts` e `tests/integration/sprints-import.test.ts` cobrem divergência, aprovação, tentativas instáveis, repetições, duplicatas, conflitos, tentativas ausentes, identidade estrangeira e histórica, observações insuficientes, controles, anexos ilegíveis, ofertas, uso, validade, indisponibilidade, revogação e isolamento. Asserções suaves (`expect.soft`), vários specs por relatório e anexos em arquivo (`path`) ficam fora e exigem nova decisão.
