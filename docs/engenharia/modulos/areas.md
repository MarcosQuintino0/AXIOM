# Áreas de QA

```mermaid
flowchart LR
  CLI["cli"] --> Area["src/modules/AREA"]
  Area --> Decl["capability.json"] --> Indice["quality/capabilities.json"]
  Area --> Contexto["context"]
  Area --> Ferramentas["tools"]
```

| Aspecto | Descrição |
| --- | --- |
| Finalidade | Métodos e regras de negócio do QA: planejamento, investigação, cobertura, comparação, ciclo e relatório. |
| Fora | Leitura de formato externo, que pertence a um adaptador. Orientação ao modelo, que pertence à skill. Política comum, que pertence ao núcleo. |
| Entradas | Resultados públicos de contexto, ferramentas e de outras áreas. |
| Saídas | Decisões, registros da sessão e relatórios. |
| Dependências | `modules`, `context`, `tools`, `core` e `contracts`. Uma área importa a entrada pública da outra e consome seu resultado. |
| Permissões | As declaradas em `capability.json`, sempre limitadas pela missão. |
| Falhas | Lacuna explícita quando falta evidência. Nenhuma falha vira cobertura ou defeito confirmado. |
| Testes | Testes focais da área e casos negativos de [capacidades](../../../tests/contracts/capabilities.test.ts). |
| Evidências | Artefatos da sessão com referência à prova. |
| Custo | Declarado no campo `cost`. |
| Reversão | Remova a pasta com sua declaração e rode `npm run architecture:index`. As outras capacidades mantêm o resultado. |
