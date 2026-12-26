# 2026-12-26-acervo-regressao · Comparação por pergunta no Acervo

Estado · Proposta · 2026-12-26

## Contexto

Uma nova consulta pode acertar duas perguntas e deixar de responder uma antes correta. O total melhora e esconde uma perda. Algumas provas de desenvolvimento têm rótulos, outras conservam somente as referências entregues. A reserva independente não pode virar material de ajuste.

## Decisão

Manter uma bateria sintética aberta na suíte e dois modos de comparação em `knowledge:benchmark`. Usar `--history` com relatórios nativos do mesmo lote e perfil. Para outros indicadores, receber resultados corrigidos externamente com `--regression`. Comparar os pares, recusar entradas incompatíveis e sinalizar qualquer perda mesmo com saldo positivo. Preservar os modos antigos. Publicar somente contagens agregadas das provas externas.

## Consequências

A suíte completa repete os controles abertos. As [provas históricas e de agentes](../../engenharia/regressao-acervo.md) exigem preparação separada e não fazem chamadas pagas na integração contínua. O responsável ainda precisa conferir a origem, a integridade e a população dos dois lotes. Comparar identificadores não autentica o conteúdo. Quando faltam rótulos, só cabe afirmar se os pacotes coincidem. A [primeira medição](../../../evals/results/2026-12-26-acervo-regressao.md) delimita o que foi possível repetir.
