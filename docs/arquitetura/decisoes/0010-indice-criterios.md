# 0010 · Localizar critérios em catálogos privados

Estado · Proposta · 2026-12-17

## Contexto

O [ADR 0008](0008-consulta-criterio.md) exige que o operador identifique um catálogo. Aplicar a consulta completa a todos os catálogos repete a validação de todas as coleções. Em uma amostra local com dez catálogos, cem mil critérios e uma única regra sintética, cinco buscas completas levaram de 1,28 a 2,02 segundos cada. Uma consulta com catálogo conhecido levou de 125 a 198 ms. Em outro ensaio de dezesseis buscas, filtrar os JSON antes da validação levou em média 295 ms e uma tabela em memória com conferência dos resumos levou 218 ms. Houve carga concorrente. Os ensaios não mediram consultas a sessões reais nem demonstram ganho da persistência.

## Decisão

Manter a consulta por catálogo. Oferecer um índice privado opcional para recuperar a localização sem precisar reconstruir o conjunto a cada processo. Usar a transação e a política de revogação do SQLite por produto. Separar a entrega, a revisão da base e a concessão de fontes. Substituir a geração inteira em uma única transação. Guardar resumos de identificação e de conteúdo, sem textos de regras, nomes de testes ou caminhos de origem.

Conferir os catálogos concedidos também na leitura. Uma localização só orienta a seleção do arquivo. Resolver a autoridade e a prova diretamente na origem. Em caso de ambiguidade, pedir um discriminador ao operador. Quando houver mudança, não reaproveitar uma aprovação guardada. Revogar uma fonte invalida os índices do produto, inclusive os de outras entregas.

## Consequências

O custo de leitura ainda cresce com o volume de arquivos. Os resumos detectam divergências e não dão sigilo a quem já possui acesso ao banco. Cabe ao operador isolar o diretório. Uma transação SQLite não congela arquivos externos. O índice pode perder utilidade entre a construção e a próxima consulta. Para reverter, suspender a construção e a consulta indexada. Não remover bases dos usuários.

Comparar consulta direta, busca com filtragem e índice persistido antes de recomendar adoção. Incluir tempo de validação, memória, espaço, reconstrução e falhas após interrupção. Se o índice não oferecer vantagem suficiente, conservar o caminho direto.

Ao interromper uma substituição de cem mil referências antes da confirmação, o SQLite exigiu uma abertura com escrita para recuperar o diário. Até lá a leitura falhou. Exigir concessão própria de recuperação para essa abertura e executar uma verificação rápida no banco. Manter as leituras sem escrita, inclusive quando houver uma recuperação pendente.
