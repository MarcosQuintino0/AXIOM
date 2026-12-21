# 0052 · Consulta de memória após o plano independente

Estado · Aceita · 2026-12-21

## Contexto

A [memória local](0040-memoria.md) registra regras e observações. Um recibo ajuda a localizar uma missão anterior e não fornece autorização para reutilizar seus resultados. Inserir histórico na abertura pode orientar a escolha de caminhos antes da análise da mudança.

## Decisão

Oferecer [consulta local explícita](../../continuidade-investigacao.md) em `knowledge continuity`. A CLI valida concessão, componentes e fontes de todo o arquivo antes de usar a projeção pura. A visão considera conflitos globais antes da seleção por chave e componente. Diante de um vínculo pendente, indicar apenas a chave a revalidar. Uma fonte parcial, conflito sem chave ou componente do plano desconhecido impede a consulta. A CLI usa o leitor local com limite de tamanho do Knowledge.

O JSON preserva produto, entrega, data, fonte e vínculo ao plano. A forma curta apresenta as mesmas pistas para leitura. O operador confere a data e as autorizações. O comando não lê recibos, cria regras, modifica a memória, muda sessões ou inicia testes. A entrada por produto e a skill padrão continuam independentes desta estratégia.

## Consequências

Capacidade opcional compatível, impacto MINOR no ciclo de desenvolvimento aberto. A declaração de escopo é local e as fontes não são autenticadas aqui. A necessidade de preparar chaves e versões pode custar mais que filtrar poucas notas. O [estudo](../../../evals/results/continuidade.md) mede o recorte e uma simulação, sem demonstrar ganho em produção. Uma ativação automática exige nova decisão e avaliação própria. Para reverter, retire a ação e sua projeção em outro PR. Nenhuma migração do acervo é necessária.
