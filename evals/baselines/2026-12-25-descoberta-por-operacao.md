# Referência para a descoberta de campos por operação

A V32 foi extraída do commit `7dbe3cf3071f8d987e57571f6bbf8a7c6896ea79`
e executada em diretório separado. A primeira tentativa parou antes de
ler a amostra por ausência de um recurso compilado da interface. O
recurso da mesma base foi reposto e a rodada repetida. O
[protocolo](../experiments/2026-12-25-descoberta-por-operacao.md) separa seleção de regras, observação
de respostas e atuação dos operadores.

## Formatos públicos

- [Exemplos da Stripe](https://github.com/stripe/openapi/blob/2b75040c793dde22a3382eed6054a4bdbcf6e028/openapi/fixtures3.json).
- [Exemplos das respostas do GitHub](https://github.com/github/rest-api-description/blob/969698b2f8d0d511d3ed208a3868d0772d4f5df6/descriptions/api.github.com/api.github.com.2022-11-28.json).
- [Recursos do JSONPlaceholder](https://github.com/typicode/jsonplaceholder/blob/7ae4432ac3f60e7226a899c25e04826207d07098/data.json).
- Dados da PokeAPI para [habilidade](https://github.com/PokeAPI/api-data/blob/b8b5ba7f990ced20bdffdb902685a9ea69df1931/data/api/v2/ability/1/index.json), [fruta](https://github.com/PokeAPI/api-data/blob/b8b5ba7f990ced20bdffdb902685a9ea69df1931/data/api/v2/berry/1/index.json) e [tipo](https://github.com/PokeAPI/api-data/blob/b8b5ba7f990ced20bdffdb902685a9ea69df1931/data/api/v2/type/1/index.json).
- Controle adicional escolhido depois da implementação com [dados geográficos de mledoze/countries](https://github.com/mledoze/countries/blob/b308798e6a52c231b192eec2fcefeb886a7e16bc/countries.json), sob [ODbL 1.0](https://github.com/mledoze/countries/blob/b308798e6a52c231b192eec2fcefeb886a7e16bc/LICENSE).

Os arquivos de dados foram mantidos fora do repositório. Um autor
independente escolheu três registros por família. Cada registro recebeu
uma operação GET de teste com rota fixa, três requisitos de comparação
e um vizinho volátil simulado. A primeira amostra contém 19 caminhos
simples, 11 aninhados sem lista e seis com lista. Não são requisitos
oficiais desses serviços. Não houve tráfego contra os serviços.

## O que reproduzir

1. Ingerir as regras antes de escolher a mutação. Revisá-las separadamente
   e referenciá-las no mapa de uma entrega por família. Usar o mesmo mapa
   autorizado para as condições pareadas.
2. Alterar uma folha por vez. Verificar que o comparador a distingue e que
   deixa de distingui-la ao ignorá-la. Incluir o vizinho na lista.
3. Na V32, conferir o primeiro critério predefinido por operação. Em
   separado, fazer a união das respostas ao conferir um vínculo de cada
   vez para todas as regras. Na candidata, usar um único arquivo por
   missão e indicar a operação na CLI. O número de vínculos não mede o
   trabalho de preparar regras e aprovações, comum aos três cenários.
4. Conferir sem exclusões, com o vizinho e com o vizinho mais uma chave
   sem relação. Não confundir três configurações por exemplo com três
   respostas de sistemas diferentes.
5. Remover a mesma chave dos dois lados. Para um caminho terminado em
   lista de escalares, esvaziar a lista em vez de criar posições nulas.
   Conferir também omissão de um lado e controle com ruído legítimo.

Antes da proteção, 36 das 36 mutações iniciais e nove das nove adicionais
passam como iguais quando mascaradas. Uma omissão idêntica nas duas
versões também passa como igualdade. O comparador de respostas se manteve
o mesmo. Os vínculos e a verificação de evidência mudaram.
