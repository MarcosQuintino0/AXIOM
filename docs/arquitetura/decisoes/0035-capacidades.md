# 0035 · Declarações de capacidade por módulo

Estado · Proposta · 2026-12-19

## Contexto

Acrescentar uma capacidade exigia editar listas centrais e documentos espalhados. O controle de arquitetura não via importações de `src/` para código de avaliação, porque caminhos fora de `src/` eram ignorados. Não havia um índice comum verificável das capacidades nem um exemplo de extensão reversível.

## Decisão

Cada área em `src/modules/` pode manter um `capability.json` na própria pasta, com `id`, `version`, `purpose`, `inputs`, `outputs`, `uses`, `dependsOn`, `permissions` e `cost`. O dono é a pasta, derivada pelo gerador. `scripts/engineering/capabilities.ts` descobre as declarações sem executar código e verifica formato, ID duplicado, referência inválida, ciclo, camada proibida pela regra de `modules` em `quality/architecture-policy.json` e importação real de camada não declarada. O índice comum `quality/capabilities.json` é gerado por `npm run architecture:index` somente quando não há pendências. `npm run lint:architecture` rejeita índice desatualizado e `npm run inspect:architecture` publica a cópia em `artifacts/engineering/`. O controle de camadas passa a rejeitar importações de `src/` para `scripts/`, `tests/`, `evals/` e `evaluation/` com o código `evaluation`.

As declarações são intenção, nunca concessão. O roteamento de `product` em `src/modules/product/capabilities.ts` permanece igual. A primeira versão declara apenas `coverage-review` e `evidence-trace`. O [guia modular](../../engenharia/modulos/README.md) e o [roteiro de extensão](../../engenharia/extensao.md) descrevem o uso.

## Alternativas

- Registro em TypeScript importado por um coordenador. Exigiria editar o coordenador a cada extensão e executar código para gerar o índice.
- Derivar tudo das importações. Não capturaria finalidade, permissões nem custo.
- Migrar o roteamento de `product` para as declarações agora. Mudaria um contrato em uso sem medição e fica para uma decisão própria.

## Consequências

Mudança interna de engenharia (PATCH). Não altera comandos, sessões nem a saída de `product`. Custo: manter o índice gerado junto com as declarações e cobrir as áreas aos poucos. Áreas sem declaração continuam válidas. Os casos negativos e o exemplo descartável de recibo sintético ficam em `tests/contracts/capabilities.test.ts`. Reversão: um novo PR remove as declarações, o índice, a chamada em `check-architecture.ts` e `inspect-architecture.ts` e o padrão `EVALUATION` em `scripts/architecture.ts`.
