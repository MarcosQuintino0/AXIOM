# Onde a investigação funcional perdeu defeitos?

**Prioridade sugerida para diagnóstico** — verificar como o investigador escolhe os dados e a sequência depois de chegar à área certa. Em equipamentos, na cooperativa e em operações de tempo, os registros mostram testes próximos do necessário que deixaram de exercitar uma condição decisiva. Também há casos em que a previsão existia e o teste parou antes de produzir prova.

**A causa principal continua aberta.** Faltam registros comparáveis sobre quais opções estavam disponíveis, quais foram previstas e o que motivou a escolha. Uma ação ausente pode decorrer de regra desconhecida, interpretação, orçamento ou dificuldade de execução. Uma repetição de uma família não representa uma nova família.

Esta leitura usa os resumos públicos disponíveis em `2d5e057`. A única execução nova foi um contraste determinístico do laboratório. Não houve campanha de descoberta, consulta a material privado ou abertura da reserva. Os exemplos da [análise por episódio](perdas-por-episodio.md) detalham parte dos mesmos registros.

## O que os experimentos recentes permitem comparar

As letras identificam os grupos de cada estudo e podem mudar de significado entre estudos. Os números em cada linha seguem a ordem das versões. Os totais não devem ser somados entre tarefas.

| Fonte | Protocolo | Unidade e grupos | Acertos e perdas registrados | Consumo ou limite |
| --- | --- | --- | --- | --- |
| [EXP-0013 choose](investigacao-f3.md) | Decisão dirigida, três caminhos | 6 oportunidades por braço, B × P | B 4/6, P 2/6 | 184.079 e 187.624 tokens |
| EXP-0013 reading | Interpretação com evidência fornecida | 12 decisões, B × P | 12/12 nos dois | 92.685 e 93.940 tokens |
| EXP-0013 chamado, regressão, reprodução | Descoberta restrita, seis opções, até dois caminhos e uma confirmação | 3 alvos por braço, B × P2 | 2/3 × 2/3, 2/3 × 3/3, 3/3 × 3/3 | Ver fonte |
| EXP-0013 livre | Descoberta restrita, mesmo formato | 8 positivos e 4 controles por braço, B × P2 | 2/8 × 2/8, três controles sem crédito por formato JSON | 278.022 e 318.703 tokens, +14,6% por alvo em P2 |
| EXP-0013 memory | Decisão dirigida | 12 contextos, sem fonte × opcional × fornecida | 8/12, 12/12, 12/12 | 10.005 → 12.497 tokens por acerto na opcional |
| [EXP-0014](busca-f31.md) | Recuperação determinística de regra, sem investigação | 24 positivos e 12 negativos | R 2/24 em primeiro, 12/12 abstenções, zero pares válidos | Nenhuma sessão executou R |
| [EXP-0015](busca-retomada.md) | Recuperação determinística em três tamanhos | 24 positivos e 12 negativos | Nenhum método atingiu 22/24 entre três | 109.157 tokens nas três sessões de calibração de B, fora as sondas |
| [EXP-0016 livre](entrada-funcional.md) | Descoberta livre aberta | 2 alvos e 2 controles por braço, M × B | 2/2 × 2/2, controle com alerta indevido em M 1/2, B 0/2 | 164.187 e 269.415 tokens |
| EXP-0016 restrito | Decisão dirigida | Dez decisões por braço, B × C | B 10, C 9, C perdeu uma previsão em família crítica | 93.897 e 94.408 tokens |
| [EXP-0017](recepcao-f33.md) | Chamada natural, preparo e execução | Seleção da skill e recebimento, 16 sessões fatoriais | Seleção 0/16, decisão adequada 11/16, uma execução sem selo pelo teto de 240 unidades | 1.042.479 tokens em 39 sessões |
| [EXP-0018](pacote-f34.md) | Preparo | 2 de 4 preparos iniciados | Zero missões comparativas, parada por supervisão | 285.026 tokens operacionais |

### Por que o empate em 2/8 merece atenção?

No [bloco livre do EXP-0013](investigacao-f3.md), a referência B e a política P2 tiveram dois acertos cada. A [comparação pareada](../aprendizados/APR-0016.md) registrou dois ganhos críticos e duas perdas não críticas de P2. Assim, os quatro acertos foram exclusivos de um dos lados. Os outros quatro alvos escaparam de ambos, incluindo um crítico. A amostra é pequena e a escolha ocorria entre caminhos restritos.

Os totais não mostram o conjunto de ações disponíveis para cada alvo, a regra compreendida ou o efeito que cada investigador chegou a observar. O salto de 8/12 para 12/12 com fonte fornecida mede uma tarefa dirigida. Na [calibração do EXP-0014](busca-f31.md), o desvio de acesso ao dossiê também limita a interpretação das ações.

No EXP-0016, o modelo sem o kit e o perfil com o kit já atingiram o teto de 2/2. O segundo gastou 64,1% mais tokens por alvo e não carregou o corpo da skill nas quatro sessões. O alerta indevido a menos é uma pista que não pode ser atribuída ao manual. Já os EXP-0017 e EXP-0018 pararam antes dos pares livres, respectivamente na entrega do relatório e na supervisão. Nenhuma dessas interrupções mede perda de descoberta.

## O que aconteceu nas investigações anteriores?

A [validação V9](../../docs/validacao-v9.md) documenta sessões com outras versões, modelos e orçamentos. As linhas remetem ao texto em `2d5e057`. A tabela identifica a primeira lacuna sustentada usando as categorias da [fase 3.4, seção 7](../../docs/engenharia/fase-3-4.md#7-fechamento-e-transição). A confiança é maior na descrição das ações que na explicação da escolha.

| Tarefa e linhas da V9 | O que a fonte registra | Primeira lacuna e dúvida que permanece |
| --- | --- | --- |
| Equipamentos, 115–132 | Só 1/6 combinou um histórico de duas avarias com uma devolução sem nova avaria. A proposta não entregou a dica em nenhuma de suas 12 sessões. | Caminho. A ação era possível. Falta saber se a regra foi compreendida e a alternativa foi considerada. |
| Cooperativa, 945–947 | 4/9 encontraram a ocupação incorreta ao aumentar a encomenda e voltar à mesma fornada. Nas cinco perdas, os investigadores também trocaram de fornada. | Caminho. As reexecuções não mostraram diferença no trecho comum. A leitura do manual e o motivo da escolha não estão discriminados. |
| Formulários, 1083–1085 | Quatro sessões omitiram a combinação de precisões. Uma registrou a rejeição de 0,125, mas interrompeu as verificações e não isolou o problema. O único acerto tinha uma asserção invertida e foi validado pelas respostas. | Caminho em quatro sessões e prova em outra. A regra correta no relato não torna a asserção adequada à regressão. |
| Operações de tempo, 1087 e 1227–1231 | Em uma série, nenhuma das seis sessões combinou exportação de duração com outro conjunto de algarismos. Em outra, a diferença já aparecia antes de uma asserção interromper o ensaio. | Caminho na primeira série. A segunda preservou o acerto e deixou uma asserção pendente. Comparar os passos evita confundir interrupção e ausência de observação. |
| Estoque, 1105 | A versão 23 relatou a reserva indevida após expedição, mas a confirmação passou a depender de uma entrega posterior. Um seletor encontrou duas células. | Execução e prova. Conferir o saldo logo após a saída isolaria o efeito. Falta distinguir uma limitação do seletor de uma decisão de adiar a conferência. |
| Cálculos, 206–228 | O operador corrigiu a forma da chamada mantendo os dados e as previsões. Dois defeitos então apareceram. | Execução. Há evidência direta da previsão anterior. A recuperação exigiu intervenção humana e não mudou a pontuação original. |
| Reserva de sala, 487–508 | Os seis investigadores variaram a duração. Ninguém a manteve para verificar a taxa. As 72 previsões dos três contratos estavam corretas para os dados escolhidos. | Escolha dos dados em tarefa dirigida. Não sabemos se o limite de quatro entradas excluiu uma opção já considerada. |

### O que enfraquece a hipótese de má priorização?

Dois revisores atribuíram 15 perdas à condição, aos dados ou à sequência no recorte resumido na linha 875. Esse total descreve pareceres, não 15 famílias independentes. Na linha 915, os planos elegíveis não registravam a condição decisiva junto com seu efeito. O registro incompleto impede separar uma opção não prevista de outra deixada para depois.

As séries 32, 42 e 50 tentaram 148/149, 162/163 e 87/89 riscos iniciais altos, respectivamente. Havia empates na prioridade alta. Esses números mostram que os riscos registrados foram visitados, mas pouco dizem sobre a melhor ordem ou a qualidade dos dados escolhidos. A [simulação da rodada 45](perdas-por-episodio.md) também indica que substituir entradas para aumentar a diversidade pode piorar o resultado.

## Contraste reproduzido

**O que o contraste mostra.** O replay sintético do [guia de diagnóstico](../../docs/engenharia/diagnostico-funcional.md) usa `replayTransition`, de [`transition.ts`](../../scripts/observatory/missions/transition.ts), que emite os vereditos abaixo. Ele separa um defeito de uma prova ausente.

A cadeia de missão de [`diagnosis.ts`](../../scripts/observatory/missions/diagnosis.ts) é outra peça. Observa descoberta, corpo, regra, ação, controle e efeito, e declara que nada infere sobre compreensão ou intenção. Hipótese e escolha de caminho não são representáveis em nenhuma das duas.

O laboratório foi executado em 20/12/2026 no commit `2d5e057`.

- Os quatro arquivos de teste indicados no guia deram **74 testes, 74 aprovados, zero falhas**.
- O replay usou a mesma semente e a mesma edição (`edit` de `u` em `a` para 8), com duas repetições em cada caso.

| Caso | Roteiro | Falha injetada | Veredito | Evidência ausente | Divergência |
| --- | --- | --- | --- | --- | --- |
| A | Ler, aplicar, ler, avançar, avançar, ler | `lost-edit` | `diverged` | nenhuma | índice 5, a partir de zero (sexto passo), entidade `a` |
| B | O mesmo sem a última leitura | `lost-edit` | `insufficient` | `settled-read` | nenhuma |
| C | Igual a A | nenhuma | `matches-control` | nenhuma | nenhuma |

**Leitura dos casos.**

- Em A e B, a leitura imediata após a edição mostrou `a = 8`, igual ao controle.
- A falha simulada reverte a edição no primeiro ciclo, mas só a leitura após o segundo ciclo revelou `a = 7` em A.
- Em B falta a leitura que distinguiria as duas versões. A prova ficou incompleta.

**Limite.** O resultado vale para uma semente e uma falha simuladas em memória. Não comprova persistência real nem explica perdas históricas.

Para repetir, use Node 24 na raiz do projeto.

```sh
npm ci
node --import tsx --test tests/unit/mission-diagnosis.test.ts tests/unit/mission-transition.test.ts tests/unit/mission-events.test.ts tests/unit/mission-reconcile.test.ts
```

Em seguida, rode o comando `replayTransition` do guia para o caso A. Para B, retire o último `read` do roteiro. Para C, passe `null` no lugar de `'lost-edit'`.

## Qual decisão vem primeiro?

Antes de propor uma nova orientação, distinguir [H02 e H03](../../BACKLOG.md). A regra chegou tarde ou a investigação omitiu o caminho apesar de compreender a regra? A análise histórica identifica uma lacuna de cobertura que vale investigar. Ela não seleciona uma causa para a versão atual.

O menor contraste proposto seria conferir, **apenas se houver registros autorizados e suficientes** do bloco livre do EXP-0013, os acertos e as omissões nos mesmos pares. Anotar se a opção decisiva estava disponível, quando a regra chegou, se houve previsão correta antes da ação, qual caminho foi escolhido, qual efeito foi observado e o que ficou comprovado. Uma leitura da regra, sozinha, não comprova compreensão.

- **Medida.** Contar famílias distintas em cada condição e informar o total avaliável, os acertos de comparação e as desconhecidas. Separar controles e perdas críticas. Preservar causas simultâneas.
- **Decisão proposta.** Se a regra relevante chegou tarde ou ficou ausente em pelo menos duas famílias independentes, examinar H02. Se a previsão correta antecedeu a escolha, havia ação viável e mesmo assim a sequência ficou de fora em pelo menos duas famílias, examinar H03. Exigir em ambos os casos que os registros diferenciem as explicações concorrentes. O limiar serve para triagem e não autoriza adotar uma mudança.
- **Parada.** Sem autorização, rastreabilidade, equivalência ou registro das opções e da sequência, deixar o indicador indisponível. Uma restrição de acesso, execução interrompida ou prova ausente precisa de diagnóstico próprio. Não completar lacunas com o gabarito.

Nenhuma nova campanha fica liberada por esta leitura. Para voltar à comparação do pacote ainda valem a validação prévia do supervisor e a aprovação do protocolo registradas no [roadmap](../../ROADMAP.md).
