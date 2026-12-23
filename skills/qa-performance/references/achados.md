# Formato do achados.json

Você escreve texto e referências. Os tempos, porcentagens e contagens vêm das comparações: a CLI recusa um número com `ms` ou `%` que nenhuma comparação mediu. Metas em critérios de aceite, como "pelo menos 20%", são permitidas.

```json
{
  "formato": "performance-achados-v1",
  "achados": [
    {
      "id": "PERF-001",
      "titulo": "Listagem consulta o banco uma vez para cada item",
      "api": "GET /itens",
      "prioridade": "alta",
      "comparacao": "listar-itens",
      "explicacao": "A lista volta ao banco para cada linha. Quanto maior a página, mais demora.",
      "causa": { "texto": "Carregamento de um por um no serviço.", "evidencias": ["E1", "E3"] },
      "solucao": {
        "texto": "Carregar os dados relacionados em lote.",
        "alternativa": "Uma consulta única com junção, pior com paginação."
      },
      "riscos": [
        {
          "alvo": "Outras chamadas do mesmo método",
          "descricao": "Outro chamador mudaria de comportamento.",
          "situacao": "nenhum-impacto-encontrado",
          "evidencias": ["E2"]
        },
        {
          "alvo": "Tela da lista",
          "descricao": "A ordem exibida poderia mudar.",
          "situacao": "nao-verificado",
          "evidencias": [],
          "motivo": "O código da tela não foi fornecido. O time de frontend pode conferir."
        }
      ],
      "evidencias": [
        {
          "id": "E1",
          "tipo": "codigo",
          "mostra": "Consulta dentro do laço",
          "arquivo": "src/main/java/loja/ItemService.java",
          "linha": 42,
          "trecho": "repository.findDetails(item.getId())"
        },
        {
          "id": "E2",
          "tipo": "busca",
          "mostra": "Único chamador do método",
          "texto": "itemService.list(",
          "ocorrencias": ["src/main/java/loja/ItemController.java:17"]
        },
        {
          "id": "E3",
          "tipo": "arquivo",
          "mostra": "Consultas por requisição antes da mudança",
          "arquivo": "diagnosticos/itens-original.json"
        }
      ],
      "condicoes": "Backend e banco locais, com massa sintética.",
      "nao_verificado": ["Banco em outro servidor"],
      "reproduzir": ["Restaurar a massa", "Rodar o teste de listagem nas duas versões"],
      "criterios_de_aceite": ["O número de consultas não cresce com a página", "Os testes existentes passam"],
      "desfazer": "Remover a alteração do mapeamento. Não há mudança no banco."
    }
  ],
  "sem_recomendacao": [
    {
      "api": "POST /login",
      "motivo": "O tempo vem da proteção da senha, que não deve ser enfraquecida.",
      "evidencias": ["src/main/java/loja/AuthService.java:30"]
    }
  ],
  "limites": ["Uma máquina só, sem serviços externos"]
}
```

## Ligação com a comparação

- `comparacao` é o `--id` usado em `comparar`, e `api` repete o texto exato de `--api`.
- O diff do chamado vem do arquivo que a CLI gerou ao comparar as duas pastas. Não o escreva à mão. Se ele tiver mudança que não faz parte da melhoria, refaça a cópia e a medição.
- O nome do diagnóstico é o `--id` informado em `diagnosticar`.

## Os três tipos de evidência

- `codigo`: `arquivo` é relativo a uma das fontes e `trecho` precisa estar na `linha` indicada.
- `busca`: `texto` é procurado literalmente nas fontes, e `ocorrencias` lista **todos** os resultados como `arquivo:linha`. A CLI repete a busca e recusa diferença.
- `arquivo`: caminho relativo à pasta de evidências da missão (`.qa/performance/<produto>/`), como um diagnóstico, um plano ou um log.

Todo risco verificado cita evidência. `nao-verificado` exige `motivo`. Um achado sem `comparacao` fica como hipótese e não vira chamado. `sem_recomendacao` aceita o ID de uma evidência, um arquivo da pasta de evidências ou `fonte:linha`.
