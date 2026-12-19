# Contratos

```mermaid
flowchart LR
  Nucleo["core"] --> Contratos["src/contracts"]
  Areas["modules"] --> Contratos
```

| Aspecto | Descrição |
| --- | --- |
| Finalidade | Tipos e validadores compartilhados entre camadas. |
| Fora | Implementações, entrada e saída de arquivos e regras de área. |
| Entradas | Valores já carregados. |
| Saídas | Tipos e verificações puras. |
| Dependências | Apenas `contracts`. |
| Permissões | Nenhuma. |
| Falhas | Rejeição explícita do valor inválido. |
| Testes | `tests/contracts` com casos válidos e negativos. |
| Evidências | Os próprios testes de contrato. |
| Custo | Baixo para adicionar campos opcionais. Remover um campo é quebra. |
| Reversão | Migração compatível: aceite o formato antigo, grave o novo e registre o ADR. |
