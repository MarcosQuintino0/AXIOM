# CLI

```mermaid
flowchart LR
  Operador --> Entrada["src/cli.mjs · src/cli.ts"] --> Grupos["src/cli/*"] --> Areas["src/modules"]
```

| Aspecto | Descrição |
| --- | --- |
| Finalidade | Converter argumentos em chamadas, delegar a operação e apresentar o resultado. |
| Fora | Regras de negócio do QA, leitura de formatos externos e política de sessão. |
| Entradas | Argumentos, `--root` e variáveis declaradas pelo operador. |
| Saídas | JSON ou texto no terminal e código de saída. |
| Dependências | Todas as camadas, conforme `quality/architecture-policy.json`. |
| Permissões | As da missão carregada pelo núcleo. A CLI não concede acesso. |
| Falhas | Mensagem técnica e código diferente de zero, sem estado parcial. |
| Testes | `tests/integration` pela entrada que o operador usa. |
| Evidências | Saída do comando e artefatos gravados pela área chamada. |
| Custo | Baixo. O custo vem da área acionada. |
| Reversão | Novo PR removendo o comando. Contratos já publicados seguem o [versionamento](../../governanca/versionamento.md). |
