# 0008 · Consulta de critério por entrega

Estado · Proposta · 2026-12-17

## Contexto

O mapa permite combinar uma regra de negócio, uma revisão humana e resultados de testes de origens distintas. Uma skill que precisa justificar a situação de um critério deve conseguir conferir o vínculo com uma tentativa específica sem exportar o mapa inteiro. Uma aprovação local no catálogo e um resultado externo, por si sós, não identificam uma decisão do acervo nem uma comparação registrada na sessão.

## Decisão

Acrescentar a consulta opcional `product-map criterion` ao módulo do mapa. A pessoa responsável concede o catálogo revisado, as sessões e as fontes permitidas para a tarefa. A solicitação separada identifica a entrega completa, o critério, sua revisão e o arquivo de escopo autorizado. O catálogo não pode substituir esse arquivo. A consulta exige missão assistida e mantém a [separação por produto](0004-conhecimento.md).

A autoridade da regra usa organização, produto, versão, data, fontes e revisão do conhecimento. A identidade da execução inclui também ambiente, perfil e revisões dos componentes. Comparar essas identidades separadamente evita exigir uma cópia da regra para cada ambiente ou usar uma execução de outra entrega como prova atual.

Exigir a referência explícita à decisão do acervo e o vínculo revisado da comparação. Para dar crédito nesta consulta, exigir a prova de sessão da entrega atual, com recibos do plano e do resultado. Distinguir cobertura do desfecho da execução. Tratar ausência de autorização e ausência de regra sem revelar o conteúdo de critérios omitidos.

## Consequências

A cada consulta, validar o catálogo completo antes de selecionar os vínculos. Uma referência inválida pode interromper o pedido mesmo em outro critério. Esse custo deve ser medido antes de introduzir um índice persistente.

A resposta oferece identificadores para conferência na área privada. Não exporta páginas, não altera o catálogo e não promove testes. Sessões e fontes continuam responsáveis por seus próprios registros. O mapa completo mantém suas regras para observações externas e históricas. A consulta limitada pode mostrar menos cobertura que o mapa.

Uma futura persistência de índices ou eventos precisará definir atualização, revogação, recuperação e compatibilidade antes de substituir a leitura das origens. Esta decisão não autoriza a gravação. Medir o efeito nas decisões de agentes em uma comparação separada.
