# 2026-12-25-retomada-conhecimento · Assunto da investigação na retomada

Estado · Proposta · 2026-12-25

## Contexto

Na preparação, a consulta inclui o título e o pedido da missão. Na
retomada, uma frase curta pode indicar a intenção de continuar sem
identificar o assunto. Reaproveitar qualquer contexto anterior pode
desviar um pedido específico. A [consulta opcional](0073-piloto-conhecimento.md)
já separa medição e algoritmo.

## Decisão

Avaliar a sessão uma vez antes de construir a consulta. Se a missão
mudar entre a autorização e a leitura da sessão, interromper a entrada.
O prazo usado para selecionar o assunto e oferecer o próximo passo vem da
mesma leitura. A indisponibilidade da consulta é informada depois, sem
recalcular o saldo nem duplicar pendências.

Com `QA_KNOWLEDGE_RESUME=1`, reconhecer uma lista curta de pedidos inteiros
para retomar a investigação. Incluir título e texto da missão local apenas
quando a entrega, a autorização e o hash forem válidos e a sessão
interrompida permitir continuar. Conservar o limite de 2.000 caracteres.
Texto adicional do operador mantém a busca específica sem acréscimos.
Conteúdo da missão só fornece termos de pesquisa. A rota, as permissões
e as ações vêm do pedido e das verificações normais.

O acervo é o da concessão atual. O piloto não procura outras pastas,
não herda trechos, transações ou respostas e não faz gravações. A
identidade continua vinculada ao conteúdo da missão e à entrega. Não
há garantia de distinguir uma cópia integral de arquivos idênticos.

## Consequências

Uma frase fora da lista pode ficar sem assunto. A medição distingue
a composição da consulta do resultado da busca e não comprova leitura.
Manter desligado por padrão enquanto a incidência e o benefício no fluxo
real forem desconhecidos. Remover a variável desativa o acréscimo.
A validação de identidade e a leitura única continuam valendo. Sem
migração de estado. Experimento compatível no ciclo de desenvolvimento.
