# 2026-12-24-registros-sem-conflito · Registros em arquivos próprios

Estado · Aceita · 2026-12-24

## Contexto

Quatro branches abertas, comparadas duas a duas, conflitavam nos seis pares, sempre em arquivos de registro: o CHANGELOG, o índice de decisões, a revisão de integridade com o mesmo nome e dois experimentos com o mesmo número. Gerar os índices por comando e versionar o resultado manteria o conflito no arquivo gerado.

## Decisão

Cada entrega cria o próprio arquivo. A mudança pendente fica em `mudancas/` e vai para o CHANGELOG na publicação. A revisão de integridade aceita um arquivo por entrega para a mesma base, e o verificador soma todos. Decisões, experimentos e aprendizados novos usam `AAAA-MM-DD-assunto.md`. Os numerados ficam como estão. A pasta é o índice dos novos, e as tabelas antigas não recebem linhas.

## Consequências

Duas entregas que só registram coisas novas juntam sem conflito, como confere `tests/contracts/records.test.ts`. A publicação ganha o passo `npm run registros -- --reunir`. As listas deixam de mostrar os registros novos. Os números têm um limite com folga para as branches já abertas. Quando elas terminarem, o limite pode ser ajustado ao último número usado.
