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

## Medição de desenvolvimento

Na revisão `15d19ea`, em Windows com Node 24.11.1, o caminho persistido levou 1,104 s no p95 de 30 consultas em processos novos e 369 ms no p95 de 300 consultas no mesmo processo. A média quente de 346 ms não demonstrou vantagem sobre a filtragem preliminar. A primeira construção levou 2,31 s e a segunda 1,69 s, com o mesmo resumo. O banco ocupou 6.729.728 bytes. O pico do processo de medição, incluindo a preparação, foi de 511.232 KiB.

Para repetir o ensaio, distribua cem mil critérios em dez mapas com dez mil por arquivo. Use uma regra vigente comum, sem sessões nem provas. Numere os critérios de 0 a 99.999. A partir de 91.093, some 13.337 a cada pedido, voltando ao início ao atingir 100.000. Reinicie a sequência na fase quente. Meça `product-map lookup` até a resposta, inclusive leitura dos arquivos e verificação do catálogo, excluindo a criação da massa. Não limpe o cache de disco. Ordene as durações e use a posição de 95% arredondada para cima. Confira a identidade, o catálogo, a autoridade e a ausência de cobertura em cada resposta.

A medição descreve um piloto sintético. Não representa a distribuição de regras, vínculos e sessões em um produto real. A opção permanece experimental. Mantenha a consulta direta como padrão quando a origem for conhecida.
