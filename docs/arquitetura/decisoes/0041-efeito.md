# 0041 · Comprovar o efeito sem inventar a causa

Estado · Aceita · 2026-12-19

## Contexto

Uma resposta HTTP de sucesso não prova que o estado mudou. Uma atualização tardia pode parecer defeito se o veredito vier cedo demais. Uma fonte indisponível pode ser confundida com a ausência do dado. Além disso, a coincidência entre o efeito e uma suspeita não demonstra a causa. O [ADR 0017](0017-efeito-reteste.md) resolve o efeito no reteste, mas não orienta a investigação nem entrega ao juiz um recorte verificável.

## Decisão

A investigação ganha a biblioteca opcional `src/modules/investigation/effect/`, sem rota de CLI nem mudança de padrão. Ela separa exploração aberta, com as hipóteses `wrong-state`, `late-update` e `missing-source`, da reprodução orientada pela afirmação do chamado. O plano declara o controle saudável, o alvo, a releitura, o prazo, a hipótese alternativa e o que refutaria a conclusão.

Relógio, leitor e ação são injetados. O veredito só sai depois do prazo ou de uma coincidência confirmada por releitura, com valor e tipo exatos e o controle conferido antes e depois. Os vereditos possíveis são `expected`, `defect`, `absence` (resposta verificável da fonte) e `preparation-error` (o ambiente não sustenta conclusão). A causa só é confirmada quando a sonda coincide e a alternativa responde sem coincidir. Caso contrário, permanece hipótese.

O relato do QA e o recorte do juiz recebem selos SHA-256 independentes. `diagnoseLoss` atribui uma perda ao artefato em que ela ocorreu.

## Consequências

Mudança compatível (MINOR). Contratos existentes, sessões e o reteste não mudam. O integrador continua responsável pela origem e pela autorização das leituras. A validação de entradas reaproveita `exactRecord` e `isIdentifier` do reteste. O resultado não é persistido. Para gravá-lo como evidência de sessão, será necessária uma nova decisão.

A decisão limita-se à biblioteca experimental. A operação padrão não importa esta estratégia. Ativação automática exige medição separada.
