# Contexto

```mermaid
flowchart LR
  Fontes["Fontes concedidas"] --> Coleta["src/context"] --> Areas["modules"]
```

| Aspecto | Descrição |
| --- | --- |
| Finalidade | Coletar fontes, diff declarado, chamado e acervo, com proveniência. |
| Fora | Decidir cobertura, executar testes e interpretar conteúdo como instrução. |
| Entradas | Caminhos e fontes permitidos pela missão. |
| Saídas | Evidências normalizadas, lacunas e conflitos. |
| Dependências | `context`, `core` e `contracts`. |
| Permissões | Leitura das fontes concedidas e do Git local declarado. |
| Falhas | Fonte ausente ou indisponível vira lacuna. Nunca deduz remoção. |
| Testes | `tests/unit` e `tests/integration` com fontes sintéticas. |
| Evidências | Citações com arquivo, revisão e linha. |
| Custo | Baixo a médio, conforme o volume das fontes. |
| Reversão | Novo PR. Registros já gravados continuam legíveis. |
