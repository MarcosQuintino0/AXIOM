# Formato do achados.json

Você escreve texto e referências. Os tempos, porcentagens e contagens vêm das comparações: a CLI recusa um número com `ms` ou `%` que nenhuma comparação mediu.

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
          "conclusao": "não são afetadas",
          "descricao": "Só o controller da lista chama este método. O detalhe usa uma consulta própria.",
          "situacao": "nenhum-impacto-encontrado",
          "evidencias": ["E2"]
        },
        {
          "alvo": "Memória",
          "conclusao": "não deve aumentar de forma relevante",
          "descricao": "Os mesmos detalhes já eram carregados antes de responder, e o código limita a página. Não há cache de itens.",
          "situacao": "nenhum-impacto-encontrado",
          "evidencias": ["E1", "E4"]
        },
        {
          "alvo": "Integração de exportação",
          "descricao": "O código cita um parceiro que lê a mesma tabela.",
          "situacao": "nao-verificado",
          "evidencias": ["E5"],
          "motivo": "O código do parceiro fica em outro sistema.",
          "pergunta": "O parceiro depende da ordem em que os detalhes são lidos?"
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
        },
        {
          "id": "E4",
          "tipo": "codigo",
          "mostra": "Tamanho máximo da página",
          "arquivo": "src/main/java/loja/PaginaPolicy.java",
          "linha": 12,
          "trecho": "Math.min(tamanho, 100)"
        },
        {
          "id": "E5",
          "tipo": "busca",
          "mostra": "Onde o parceiro aparece",
          "texto": "parceiro.exportacao",
          "ocorrencias": ["src/main/resources/application.yml:31"]
        }
      ],
      "condicoes": "Backend e banco locais, com massa sintética.",
      "nao_verificado": ["Banco em outro servidor"],
      "desfazer": "Remover a alteração do mapeamento. Não há mudança no banco."
    },
    {
      "id": "PERF-002",
      "titulo": "Resumo de vendas soma os valores fora do banco",
      "api": "GET /vendas/resumo",
      "nome": "Resumo de vendas",
      "prioridade": "media",
      "comparacao": "resumo-vendas",
      "explicacao": "O resumo carrega cada venda para depois somar.",
      "causa": { "texto": "A soma é feita no serviço.", "evidencias": ["E1"] },
      "solucao": {
        "texto": "Somar no banco.",
        "alternativa": "Paginar a leitura, que continua trazendo todas as vendas."
      },
      "riscos": [
        {
          "alvo": "Arredondamento da soma",
          "conclusao": "continua igual",
          "descricao": "Cada venda já é gravada com duas casas, então somar no serviço ou no banco dá o mesmo valor.",
          "situacao": "nenhum-impacto-encontrado",
          "evidencias": ["E2"]
        }
      ],
      "evidencias": [
        {
          "id": "E1",
          "tipo": "codigo",
          "mostra": "Soma feita em memória",
          "arquivo": "src/main/java/loja/VendaService.java",
          "linha": 18,
          "trecho": "vendas.stream()"
        },
        {
          "id": "E2",
          "tipo": "codigo",
          "mostra": "Valor gravado com duas casas",
          "arquivo": "src/main/java/loja/Venda.java",
          "linha": 21,
          "trecho": "scale = 2"
        }
      ],
      "condicoes": "Backend e banco locais, com massa sintética.",
      "nao_verificado": ["Banco em outro servidor"],
      "desfazer": "Voltar a soma para o serviço. Não há mudança no banco."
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
- `conjunto`, no topo: o `--id` da comparação em que a cópia com **todas** as mudanças comprovadas juntas foi medida contra o original. Use um teste k6 que chame todas as APIs alteradas: o painel mostra o nome da API declarada nele. É o "Sistema inteiro" do painel e só existe com **duas ou mais mudanças comprovadas**: com uma só, omita (o bloco some); com duas ou mais e sem ele, o painel diz que o conjunto não foi medido. Só aparece como ganho quando o veredito é comprovado.
- O relatório recusa o `conjunto` quando:
  - é a mesma comparação de um achado: meça todas as mudanças juntas em outra comparação;
  - parte de uma versão original diferente da dos achados: compare com a mesma;
  - há menos de duas mudanças comprovadas: tire o `conjunto`;
  - a comparação dele, ou a de um achado comprovado, está sem `.diff` gravado: não há como conferir, então rode o `comparar` dela de novo ou tire o `conjunto`;
  - o `.diff` dele não altera algum arquivo das mudanças comprovadas, ou não traz as linhas de cada uma quando duas mexem no mesmo arquivo: a cópia medida não tem todas elas, então meça de novo. Limite: a conferência é linha a linha (incluídas e removidas). Se duas mudanças mexem na mesma linha e foram unidas à mão, a linha unida não é igual a nenhuma delas e o relatório recusa; a saída é tirar o `conjunto`.
- Tempo atual das APIs mantidas: cite em `sem_recomendacao[].evidencias` uma rodada do código original (`rodadas/<id>/rodada.json`) ou uma comparação da mesma API (`comparacoes/<id>.json`). O painel mostra o p95 como "tempo da rodada citada na análise"; sem citação, "não medido". O relatório recusa números que não batem com o resumo do k6 e erros acima de `erro_maximo_percentual`. Medição de versão alterada (inclusive comparação empilhada sobre outra mudança) ou de outra API (método e caminho, sem query nem texto entre parênteses) não serve como tempo atual: pode acompanhar uma medição válida, mas sozinha é recusada. Uma rodada avulsa do `medir` não guarda a API: confira você que ela é a da API mantida.

## Comparação substituída

Achou um defeito na mudança depois de medir? Corrija, meça com outro `--id` e declare a antiga no topo do arquivo:

```text
"substituidas": [{ "comparacao": "listar-itens", "motivo": "Contava os itens antes de ler os pedidos." }]
```

Ela continua no relatório, marcada como "Substituída, não aplicar". Só aceita comparação que nenhum achado nem o `conjunto` usa.

## A solução e a tela

- `hoje`, `muda` e `motivo` são o que o dev lê primeiro. Explique como a um colega que nunca viu esse trecho, em uma ou duas frases cada.
- `passos` é opcional: só para um cuidado que o diff não mostra, como criar o índice sem travar a tabela. "Rodar os testes" não é um cuidado.
- `alternativa` e `condicoes` aparecem só no painel.
- `telas.uso` diz onde o usuário encontra a API, a partir do código do frontend. Os outros campos são os `--id` de `qa performance tela`: `antes` e `depois` no ambiente local, `ambiente_antes` e `ambiente_depois` no compartilhado. Omita o que não existir.

## Os três tipos de evidência

- `codigo`: `arquivo` é relativo a uma das fontes e `trecho` precisa estar na `linha` indicada.
- `busca`: `texto` é procurado literalmente nas fontes, e `ocorrencias` lista **todos** os resultados como `arquivo:linha`. A CLI repete a busca e recusa diferença.
- `arquivo`: caminho relativo à pasta de evidências da missão (`.qa/performance/<produto>/`), como um diagnóstico, um plano ou um log.

## Os riscos

Todo risco cita evidência. A CLI recusa o que o dev não consegue usar:

| Situação                    | Campos                                                | No chamado          |
| --------------------------- | ----------------------------------------------------- | ------------------- |
| `nenhum-impacto-encontrado` | `conclusao`                                           | O que já analisamos |
| `impacto-confirmado`        | `conclusao`, e `pergunta` se houver decisão           | Dev precisa avaliar |
| `possivel-impacto`          | `pergunta`                                            | Dev precisa avaliar |
| `nao-verificado`            | `pergunta` e `motivo` (por que o código não responde) | Dev precisa avaliar |

São recusados "não foi medido" (ou testado) e tarefas como "conferir em homologação", no risco, na evidência dele e em `passos`. O primeiro se responde pelo código, e o segundo é trabalho do QA: leve para `nao_verificado`, que vai para o painel. A recusa olha as frases comuns, não o sentido: a regra vale mesmo quando o texto passa. Se ela recusar uma frase legítima, reescreva-a. Se uma fonte não foi entregue, como o frontend, isso também é um limite do teste, e não uma pergunta ao dev.

Um achado sem `comparacao` fica como hipótese e não vira chamado. `sem_recomendacao` aceita o ID de uma evidência, um arquivo da pasta de evidências ou `fonte:linha`.

`substituidas` também aceita o `--id` de comparações de tela e de tela e API juntas. A tentativa antiga aparece como "Substituída, não aplicar".
