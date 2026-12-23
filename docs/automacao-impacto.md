# Impacto de mudanças na automação

O comando relaciona mudanças de contrato, de regras, de arquivos e de provas com
os casos que elas alcançam e ordena o trabalho de manutenção. Ele só lê
arquivos: não usa rede, não executa nem importa a suíte e não altera nada.

```sh
qa automation maintenance impact qa/manutencao.json
```

## Fichas por item

Para tratar um item sem ler o relatório inteiro, use
`qa automation maintenance tasks`. Veja as
[fichas de manutenção e candidatos a redundância](automacao-fichas.md).

## Pedido

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "api",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "operations": "qa/operacoes.json",
  "evidence": [{ "id": "atual", "plan": "qa/plano.json", "report": "qa/relatorio.json" }],
  "current": "atual",
  "contract": { "before": "qa/antes.json", "after": "qa/depois.json" },
  "changedFiles": ["src/clientes/reservas/cancelar.ts"],
  "history": ["atual"]
}
```

`rules`, `requirements` e `changedFiles` são relativos à suíte. Os demais
caminhos são relativos à pasta de QA. A comparação de regras exige
`baseline.rules`.

## Como o alcance é calculado

- Os imports e exports relativos de cada spec são seguidos, inclusive em ciclo.
  O alcance é `direct` quando o spec importa o arquivo (ou é o próprio arquivo)
  e `transitive` quando passa por outros arquivos.
- A mudança de contrato encontra a operação pelo método e caminho, ignorando o
  nome dos parâmetros (`{id}` equivale a `:reservaId`). Ela alcança os
  requisitos, as regras, os casos e os clientes dessa operação, além das
  operações que dependem dela em `dependsOn`.
- A regra alterada alcança os casos do catálogo e os casos dos seus requisitos.

## Spec, apoio ou massa alterados

O cartão mostra as regras, os requisitos, as fontes das regras, as exceções e as
perguntas ligadas aos casos que alcançam o arquivo. A ligação vem dos casos do
catálogo, dos requisitos e transições e de `covered` no arquivo de risco.
Compartilhar o código de uma regra nunca acrescenta casos.

- Se o caso não declara a operação, vale a única operação que cita a regra dele.
  Com várias, surge uma pergunta e nenhuma exceção é presumida.
- Os `pending` e `gap` declarados nas regras, e os casos alcançados sem regra nem
  requisito, viram perguntas. Perguntas não tornam o item ambíguo.

## Fonte de regra alterada

O arquivo alterado, como um documento de contrato, é comparado com `source.path`
sem o `#fragmento`. A mudança alcança os casos de todas as regras que o citam e,
como `transitive`, os casos das operações que dependem das operações dessas
regras.

O item é ambíguo se o arquivo não existe, se alguma regra que o cita não tem
caso localizado ou se há imports não resolvidos. O escopo então se amplia ao
domínio das regras. Regras deduzidas dos casos nunca estreitam a ampliação.

## Fila

Há um item por operação afetada. Sem operação conhecida, o item é a regra, o
arquivo ou o endpoint.

| Campo                            | Conteúdo                                                                     |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `risk`                           | Maior entre o risco da operação e o da mudança (quebra de contrato é `high`) |
| `certainty`                      | `confirmed` ou `ambiguous`                                                   |
| `changes`                        | O que mudou, sem valores esperados, observados ou de enumeração              |
| `rules`, `requirements`, `cases` | O que precisa ser revisto                                                    |
| `files`, `context`               | Arquivos envolvidos e o conjunto mínimo para abrir                           |
| `exceptions`, `questions`        | Exceções e dúvidas, incluindo as do arquivo de risco                         |

`context` lista caminhos utilizáveis, sem fragmento nem repetição, e omite a
fonte de regra ausente da suíte. `rules[].source` traz o caminho declarado, sem
fragmento, mesmo quando o arquivo está ausente. Valores esperados não são exibidos.

A ordem é: risco, ambíguos antes dos confirmados, mais casos e, por fim, o ID.
Uma adição compatível sem caso ligado entra com risco baixo e uma pergunta
sobre a necessidade de regra.

## Ambiguidade amplia o escopo

Nada é adivinhado. O item fica `ambiguous`, o relatório fica `widened` e o
item passa a alcançar todos os casos do domínio da regra conhecida, ou todo o
inventário sem regra conhecida, quando:

- o contrato não permite dizer se a mudança quebra o uso, ou uma operação saiu;
- o endpoint não corresponde a operação declarada;
- um arquivo alterado não existe, ou nenhum spec o alcança e nenhuma regra o
  cita (neste caso, o escopo é todo o inventário);
- uma fonte de regra alterada tem regra citante sem caso localizado;
- há import não resolvido que impede saber quem usa um arquivo de apoio ou uma
  fonte de regra;
- uma regra removida ainda é citada por requisitos.

Em item ampliado, `context` lista só os arquivos ligados diretamente.

## Reteste

`retest.affected` serve para iterar. `retest.onAcceptance` traz sempre todos os
casos do inventário: a aceitação exige a execução completa. `no-impact` não
autoriza pular testes.

## Histórico

Cada requisito com `protects` é avaliado em cada execução de `history`, da mais
antiga para a mais nova. Quando informado, `current` sempre entra por último, uma só vez, mesmo que falte na lista. A CLI recusa misturar organizações, produtos, ambientes, projetos, perfis ou projetos nativos. Uma execução atual de outra revisão ou entrega fica em dúvida e não apaga uma perda já registrada.

| Alerta         | Situação                                                | Efeito   |
| -------------- | ------------------------------------------------------- | -------- |
| `lost-proof`   | Já foi comprovado e agora não há comparação ou execução | Bloqueia |
| `in-doubt`     | Já foi comprovado e agora é duvidoso ou falhou          | Revisão  |
| `never-proven` | Nenhuma execução comprovou                              | Revisão  |

Retirar, alterar ou enfraquecer a proteção de uma regressão da linha de base também bloqueia. A liberação exige a aprovação correspondente (`removed`, `changed` ou `weakened`) por revisor diferente dos autores. Renomear o requisito preservando a mesma proteção é permitido.

`status` é `blocked` com bloqueio de proteção, `review` com fila ou achados e
`no-impact` nos demais casos.

## Limites

- A análise é estática. Imports calculados, apelidos de caminho e dependências
  carregadas por configuração do executor (setup global, por exemplo) não são
  seguidos. Os dois primeiros são marcados como incompletos; o último aparece
  como arquivo sem spec.
- `pending`, `gap`, exceções e incertezas aparecem como a equipe os escreveu:
  não devem conter valores sensíveis.
- Um import de pacote é considerado externo à suíte.
- O resultado indica onde revisar, não que o produto está correto.
