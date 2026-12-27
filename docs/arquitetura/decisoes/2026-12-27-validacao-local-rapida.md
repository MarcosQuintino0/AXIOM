# 2026-12-27-validacao-local-rapida · Validação local rápida e com contratos de documentos

Estado · Aceita · 2026-12-27

## Contexto

A [validação local seletiva](2026-12-26-validacao-local-seletiva.md) pede `npm run antes-de-enviar` antes do push. Uma mudança só em documentos ou skills não selecionava teste nenhum, porque a escolha seguia imports. Foi assim que um registro de mudança e uma decisão inválidos passaram no computador e falharam na CI. O comando também demorava: a seleção relia os mesmos arquivos a cada um dos 600 testes e os verificadores rodavam em fila. Numa cópia do repositório, a mudança do PR 160 levou 349 e 341 segundos, e uma mudança de um arquivo de código levou 360 segundos.

## Decisão

- A seleção lê cada arquivo uma vez por execução, inclusive os que não existem, e responde quem alcança os arquivos alterados por um índice invertido dos imports. Nada é guardado entre execuções.
- Os testes que conferem documentos e skills declaram o que leem em [local-contracts.ts](../../../scripts/ci/local-contracts.ts). Testes unitários e de integração que escrevem o caminho de um documento alterado também entram. Eles somam à seleção por imports e não gastam o limite de 40. Um teste falha se um arquivo de `tests/contracts/` não estiver declarado como leitor ou como não leitor.
- Conferências de segundos (registros, skills e Markdown) vêm primeiro, depois o build, os contratos, os demais verificadores e os testes ligados. `registros` passa a fazer parte do comando.
- Verificadores que só leem rodam lado a lado, no máximo três, somando a memória estimada de cada um sem passar do que está livre. Os testes usam até quatro processos e respeitam a [lista de exceções](../../../quality/serial-files.json). Isso substitui, para o comando local, a fila do [ADR de testes simultâneos](2026-12-25-testes-simultaneos.md).
- Os controles estáticos que só a CI rodava (`lint:architecture`, `lint:duplicates`, `lint:unused` e `inspect:maintainability`) entram na etapa paralela. A primeira CI desta mudança reprovou em `inspect:maintainability` depois de o comando local passar. Nessa execução eles levaram 5,0, 1,0, 3,7 e 12,0 segundos no Linux e 7,0, 1,2, 4,0 e 16,4 no Windows, ao lado de outros controles.
- Todos os passos continuam obrigatórios. Numa etapa em paralelo, todos terminam e cada falha é nomeada, na ordem dos passos e não na de término. As etapas seguintes não rodam.

## Alternativas recusadas

- Cache ou verificação incremental (ESLint, TypeScript, Prettier): poderia dar verde com resultado velho, e o ganho não foi medido.
- Retirar passos: `docs:check` compila `src` e `typecheck` confere também testes e scripts, então nenhum é cópia do outro.
- Rodar testes de navegador e de empacotamento quando um documento muda: custam memória e tempo para conferir a tela e o pacote. A CI continua rodando.
- Derivar os contratos só do texto dos testes: a busca por nomes de pasta achou muitos falsos positivos e perdeu testes que leem por funções auxiliares.

## Consequências

Numa cópia do repositório, o comando passou a levar de 121 a 126 segundos na mudança do PR 160 e de 102 a 107 na mudança de código, três execuções de cada. Esses números são de antes da entrada dos quatro controles, cujo custo local não foi medido isoladamente.

A lista de contratos foi conferida contra a gravação de uma execução completa. Um teste unitário ou de integração novo que leia uma pasta de documentos sem escrever o caminho fica de fora até ser declarado, e a CI continua sendo a rede. O consumo de memória sobe por alguns segundos.

Impacto PATCH no processo de desenvolvimento.
