# 0061 · Promoção observada de suítes geradas

Estado · Aceita · 2026-12-22

## Contexto

O [gate](../../automacao.md#4-revise-documentação-e-entrega) decide sobre a entrega. Para promover uma suíte gerada, o QA ainda confere à parte o plano anterior, o controle, o tipo de prova e a limpeza. O resultado do produto e a confiança na suíte são perguntas diferentes. Um `write` no plano não mostra que a gravação foi relida.

## Decisão

Criar `qa automation promotion` como [parecer aditivo em observação](../../automacao.md#parecer-de-promoção-em-observação). Separar o resultado do produto da decisão sobre a suíte e indicar o responsável por cada motivo. Aceitar no plano original o campo opcional `proof`. Confirmar o tipo observado pelo contraste revisado. Manter `gate`, `api gate`, catálogos normalizados e códigos de saída como estão. O parecer nunca registra aceite humano.

Alternativas descartadas:

- Mudar o gate geral. Entregas e planos hoje válidos passariam a ser recusados por uma regra ainda sem uso observado.
- Inferir a prova a partir de `write`. Uma escrita pode ser conferida só pelo corpo da resposta.
- Confiar na declaração de `proof`. O plano diz o que se pretende provar e não o que a comparação leu.

## Consequências

Há mais um comando e um formato de saída a manter. Planos antigos continuam válidos nos gates e vão a revisão no parecer. Uma versão anterior da CLI recusa um plano com `proof`. Impacto MINOR compatível, sem mudar o número da versão em desenvolvimento.

Limites. A CLI não autentica quem revisou nem quando o plano foi criado. Não descobre escrita não declarada no preparo. `planHash` só ajuda a comparar com a cópia preservada.

O parecer só pode deixar de ser observação por uma nova decisão. Ela precisa de registros em entregas reais autorizadas que comparem o parecer com a revisão humana, incluindo os `ready` indevidos e as retenções sem motivo, e de um plano de migração para os planos sem `proof`.

Reversão. Retirar o comando e o campo `proof`. Os gates não dependem deles. Planos que já tenham `proof` precisam perder o campo para uma CLI sem suporte.
