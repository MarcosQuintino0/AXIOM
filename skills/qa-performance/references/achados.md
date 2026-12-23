# Formato do achados.json

Você escreve texto e referências. Os tempos, porcentagens e contagens vêm das comparações: a CLI recusa um número com `ms` ou `%` que nenhuma comparação mediu. Metas em critérios de aceite, como "pelo menos 10%", são permitidas.

```json
{
  "formato": "performance-achados-v1",
  "achados": [
    {
      "id": "PERF-001",
      "titulo": "Listagem consulta o banco uma vez para cada item",
      "api": "GET /itens",
      "nome": "Lista de itens",
      "prioridade": "alta",
      "comparacao": "listar-itens",
      "explicacao": "A lista volta ao banco para cada linha. Quanto maior a página, mais demora.",
      "causa": { "texto": "Carregamento de um por um no serviço.", "evidencias": ["E1", "E3"] },
      "solucao": {
        "texto": "Carregar os dados relacionados em lote.",
        "hoje": "O serviço pega a lista e depois volta ao banco uma vez para cada linha.",
        "muda": "O sistema passa a buscar os detalhes de várias linhas de uma vez.",
        "motivo": "São poucas idas ao banco, em vez de uma por linha.",
        "passos": ["Marcar a lista de detalhes para busca em lote", "Rodar os testes do projeto"],
        "alternativa": "Uma consulta única com junção, pior com paginação."
      },
      "telas": {
        "uso": "A tela Itens chama esta API ao abrir e a cada troca de página. A tabela só aparece quando a resposta chega.",
        "antes": "itens-antes",
        "depois": "itens-depois",
        "ambiente_antes": "itens-rls"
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
      "nome": "Login",
      "motivo": "O tempo vem da proteção da senha, que não deve ser enfraquecida.",
      "evidencias": ["src/main/java/loja/AuthService.java:30", "rodadas/base-entrar/rodada.json"]
    }
  ],
  "conjunto": "mudancas-juntas",
  "limites": ["Uma máquina só, sem serviços externos"]
}
```

## Ligação com a comparação

- `comparacao` é o `--id` usado em `comparar`, e `api` repete o texto exato de `--api`.
- O diff do chamado vem do arquivo que a CLI gerou ao comparar as duas pastas. Não o escreva à mão. Se ele tiver mudança que não faz parte da melhoria, refaça a cópia e a medição.
- O nome do diagnóstico é o `--id` informado em `diagnosticar`.

## O que o painel usa

- `nome`, em `achados` e em `sem_recomendacao`: o nome que uma pessoa reconhece, como "Relatório de comissões". Preencha sempre; sem ele o painel mostra o texto da API.
- `conjunto`, no topo: o `--id` da comparação em que a cópia com **todas** as mudanças juntas foi medida contra o original. É o "Sistema inteiro" do painel, e só aparece como ganho quando o veredito é comprovado. Passa pelas mesmas conferências das comparações dos achados. Se o conjunto não foi medido, omita.
- Tempo atual das APIs mantidas: cite em `sem_recomendacao[].evidencias` uma rodada do código original, na forma `rodadas/<id>/rodada.json`. O painel mostra o p95 dela; sem ela, "não medido".

## A solução e a tela

- `hoje`, `muda`, `motivo` e `passos` são o que o dev lê primeiro. Explique como a um colega que nunca viu esse trecho.
- `telas.uso` diz onde o usuário encontra a API, a partir do código do frontend. Os outros campos são os `--id` de `qa performance tela`: `antes` e `depois` no ambiente local, `ambiente_antes` e `ambiente_depois` no compartilhado. Omita o que não existir.

## Os três tipos de evidência

- `codigo`: `arquivo` é relativo a uma das fontes e `trecho` precisa estar na `linha` indicada.
- `busca`: `texto` é procurado literalmente nas fontes, e `ocorrencias` lista **todos** os resultados como `arquivo:linha`. A CLI repete a busca e recusa diferença.
- `arquivo`: caminho relativo à pasta de evidências da missão (`.qa/performance/<produto>/`), como um diagnóstico, um plano ou um log.

Todo risco verificado cita evidência. `nao-verificado` exige `motivo`. Um achado sem `comparacao` fica como hipótese e não vira chamado. `sem_recomendacao` aceita o ID de uma evidência, um arquivo da pasta de evidências ou `fonte:linha`.
