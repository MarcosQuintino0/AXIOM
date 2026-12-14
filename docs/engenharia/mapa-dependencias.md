# Inspecionar as dependências do QA Intelligence

Em um checkout com Node 24 e dependências instaladas, rode
`npm run inspect:architecture` e abra `artifacts/engineering/architecture.html`.
A versão JSON fica no mesmo diretório. O comando gera ambos mesmo quando
encontra uma violação e nessa situação termina com erro.

## Como investigar uma mudança

1. Encontre o caminho no filtro de arquivos. Ordene por limites, alterações,
   dependências ou consumidores. Se um arquivo mudou frequentemente e afeta
   muitos consumidores, confira primeiro os contratos que eles usam.
2. Selecione o arquivo. A coluna da esquerda indica quem usa a implementação.
   A da direita inclui referências de tipo, execução e ampliação de módulo.
   Cada referência indica a linha do código na revisão avaliada.
3. Navegue entre consumidores e dependências. Uma referência de tipo pode
   afetar a compilação mesmo sem criar uma aresta em tempo de execução.
   Imports repetidos do mesmo consumidor contam uma vez no total de relações.
4. Confirme o efeito em um teste que exercite o consumidor real. A falta de
   consumidores diretos pode indicar uma entrada pública, como a CLI.

O painel usa o mesmo grafo de `npm run lint:architecture`. O limite de cada
função vem do [registro de dívida](../../quality/legacy-limits.json). O Git
fornece até 50 commits de primeiro pai que tocaram `src/`. Renomear um arquivo
inicia uma nova contagem para o caminho novo. Um clone raso pode retornar uma
amostra menor. Mudanças não commitadas aparecem no grafo do checkout, enquanto
o histórico considera apenas commits. Use um checkout limpo para publicar uma
fotografia da revisão.

## Regras para novos módulos

| Origem | Destinos locais permitidos |
| --- | --- |
| contracts | contracts |
| core | core e contracts |
| context | context, core e contracts |
| tools | tools, core e contracts |
| modules | modules, context, tools, core e contracts |
| cli | Todas as camadas declaradas |

Antes de adicionar outra camada, declare suas dependências em
[scripts/architecture.ts](../../scripts/architecture.ts), documente as
responsabilidades e inclua testes de importação aceita e recusada. Para
restringir detalhes a um pacote, use uma subpasta `internal/`. Exemplo,
`modules/orders/internal/` é acessível por `modules/orders.ts` e pelo próprio
pacote `modules/orders/`. Consumidores externos devem usar a entrada pública.
O verificador reconhece imports e exports relativos com caminho resolvível
estaticamente. A revisão independente precisa conferir caminhos calculados
em execução e a responsabilidade semântica das mudanças.
