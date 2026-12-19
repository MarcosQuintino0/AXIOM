# Ferramentas

```mermaid
flowchart LR
  Areas["modules"] --> Ferramentas["src/tools"] --> Lab["Laboratório autorizado"]
```

| Aspecto | Descrição |
| --- | --- |
| Finalidade | Executar e observar: navegador, API e inspeções locais. |
| Fora | Decidir o resultado de negócio e escolher o alvo. |
| Entradas | Passos declarativos e alvo já validado pela missão. |
| Saídas | Observações brutas com tempo e referência. |
| Dependências | `tools`, `core` e `contracts`. |
| Permissões | `run-lab-tests` somente no laboratório da missão. |
| Falhas | Indisponibilidade registrada como observação incompleta, sem nova tentativa oculta. |
| Testes | `tests/browser` e `tests/unit` com páginas e respostas sintéticas. |
| Evidências | Capturas e respostas gravadas na sessão. |
| Custo | Alto quando abre navegador. |
| Reversão | Novo PR. Mantenha o formato das observações já gravadas. |
