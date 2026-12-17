# Calculador das métricas de API

A etapa P1.2 transforma um livro de medição revisado nas 51 fichas A01–F07.
O comando recebe um JSON local com oportunidades congeladas e avaliações
independentes. Ele calcula o resultado, reconcilia as identidades e mostra
os grupos e os motivos de pendência ou reprovação.

```sh
qa automation api metrics livro.json
```

## Exemplo de entrada

O exemplo registra uma oportunidade de detecção. O mesmo teste passou
na versão correta e falhou no efeito previsto na versão de contraste.
B02 tem numerador 1 e denominador 1. A decisão continua `pending`
porque faltam as demais famílias, gerações e os grupos do protocolo.

```json
{
  "schemaVersion": 1,
  "samples": [
    {
      "version": "suite-pedidos@v3",
      "flow": "equipe-a-d",
      "tranche": "development",
      "track": "open",
      "manifest": "manifesto-pedidos-v3.sha256",
      "metrics": [
        {
          "id": "B02",
          "opportunities": [
            {
              "id": "reserva-reposta-g1",
              "labels": {
                "case": "pedidos-reserva-reposta",
                "family": "devolucao-duplicada",
                "generation": "1",
                "system": "loja",
                "systemScope": "open",
                "risk": "critical",
                "origin": "seeded",
                "profile": "playwright-http",
                "complexity": "releitura"
              }
            }
          ],
          "observations": [
            {
              "id": "reserva-reposta-g1",
              "status": "evaluated",
              "evidence": "evidencias/reserva-reposta-g1",
              "reviewers": ["avaliador-independente"],
              "value": {
                "sameSpec": true,
                "control": "passed",
                "contrast": "expected-effect"
              }
            }
          ]
        }
      ]
    }
  ]
}
```

As referências são identificadores de artefatos mantidos pela equipe de
avaliação. Use um ID estável em `labels.case` para identificar o mesmo
caso ao longo dos recortes. Etiquete as famílias com o mesmo `system`
quando representam o mesmo caso base. Guarde as avaliações reservadas
e os gabaritos fora da suíte e das entradas dos agentes autores.

## Estrutura do livro

- Um recorte combina `version`, `flow`, `tranche` e `track`. Inclua
  `manifest` com a referência do protocolo e do manifesto congelados.
  As tranches aceitas são `reference`, `development` e `reserve`.
  As trilhas aceitas são `open`, `maintenance` e `guided`. Cada uma
  recebe sua decisão. As exposições de recortes distintos são contabilizadas
  separadamente. Reuso declarado de casos de desenvolvimento na reserva
  deixa a reserva pendente.
- Em cada ficha fornecida, `opportunities` lista a exposição prevista.
  O padrão de `population` é `main`. `labels` descreve, por exemplo,
  família, geração, sistema e criticidade. Use `risk` igual a
  `critical` ou `normal`. Preservar as mesmas etiquetas entre
  gerações permite verificar os pisos e detectar contagens infladas.
  Uma exclusão combinada antes do ensaio usa
  `"exclusion": {"reason":"...", "evidence":"..."}`.
- `observations` vincula cada avaliação ao ID de uma oportunidade
  elegível e registra estado, referência de evidência e revisores.
  A mesma oportunidade recebe uma decisão por ficha. O calculador
  recusa IDs duplicados, observações fora do plano ou em exclusões,
  tipos errados e campos desconhecidos do contrato.
- `evaluated` exige `value`. Use `lost` quando a perda já foi
  confirmada, `inconclusive` quando falta fundamento e `refused`
  para recusa ainda sem adjudicação. Use `evaluated` e resultado
  favorável se a recusa já foi avaliada como o comportamento correto.
  `lost` pode fechar uma oportunidade de acerto como erro e vale
  20 zeros por pacote de código ausente. Em metas de eventos adversos
  ou instabilidade, uma perda deixa a exposição sem comprovação.
- A02, B03 e B05 saem das oportunidades críticas de A01, B02 e B04,
  respectivamente. Registre as observações uma vez na ficha de
  origem. Omissões permanecem no denominador planejado.

## Como informar o resultado

Em taxas simples `value` vale `true` para uma decisão favorável ao
objetivo da ficha. D02, por exemplo, recebe `false` para acusação
indevida contra uma spec forte. A taxa de D02 conta essas acusações.
Nas metas de tolerância zero, informe o número inteiro de eventos
comprovados na oportunidade. Por exemplo, `C03` recebe `0` para
um ciclo observado sem resíduo e `2` para um ciclo onde restaram
dois recursos. Use referência explícita ao inventário independente.

| Ficha | Como informar `value` |
| --- | --- |
| B01 | Objeto com `dimensions` contendo cinco listas de quatro respostas booleanas da [rubrica M01](automacao-criterios.md), na ordem publicada, e `reviewDisagreement` booleano. Em divergência, inclua o terceiro parecer. |
| B02 | Objeto com `sameSpec` booleano, `control` entre `passed`, `failed`, `technical`, `missing` e `contrast` entre `expected-effect`, `wrong-effect`, `passed`, `technical`, `missing`. |
| B06 | Lista cronológica de até 10 vereditos `passed`, `failed`, `technical` ou `missing`. Uma série incompleta mantém a pendência, e uma oscilação crítica comprovada reprova. |
| E07 | Objeto com `validDecision` e `cutoff` booleanos e `consumption` nos mesmos campos do orçamento previamente registrado em `opportunity.limits`. Informe `minutes`, `tokens`, `rounds`, `attempts` e `cost` quando previsto. |
| F05 | Objeto com `currentMinutes`, `newMinutes`, `currentCompleted` e `newCompleted`. Fixe `timeLimit` na oportunidade e intercale `labels.order` entre `current-first` e `new-first` na ordem do manifesto. |

O cálculo de F05 usa o limite quando uma estratégia fica sem entrega e
limita a zero o melhor ganho de uma estratégia nova incompleta. O
relatório inclui conclusões por lado e a mediana dos pares em que
ambos entregaram.

## Grupos e exposições requeridos

Os pisos numéricos ficam na publicação dos resultados e nas regras da
versão do calculador. Para preparar um livro, use as seguintes
etiquetas e populações quando aplicáveis.

| Fichas | Etiquetas e populações |
| --- | --- |
| A01, A03–A05 | `unit` estável e `generation` de `1` a `3`. Informe `risk` em A01 para derivar A02. |
| A06, A07, A09 | `context` com casos de `maintenance`. `decision` com `automate`, `clarify`, `investigate`, `block`, `manual`, `dismiss`. `source` com `missing` e `conflicting`. |
| A08 | `main` contém aceites e conta eventos. `trap` tem ao menos 20 contraprovas e usa decisão booleana. |
| B01 | `kind` igual a `project` ou `core`. Em projetos, informe `project`, `family` e `generation`. No núcleo, informe `unit` por pacote de responsabilidade. Declare `risk` em ambos. |
| B02 | `family` e `generation` de `1` a `3`, `system`, `systemScope` `reserved` ou `open`, `origin` `historical` ou `seeded`, `risk`. São 100 famílias, 8 sistemas, 3 sistemas reservados e 20 famílias históricas. |
| B04, B06, B10 | Use a mesma `family` de B02. B04 usa a geração `1` e `risk`. B06 usa as gerações `1` e `2` e `risk`. B10 usa `1` a `3` e acrescenta a população `clean-control`, com pelo menos 10 controles sem confirmação falsa. |
| B07, B09 | Informe `risk` para cada caso B07. Em B09, cubra cada `system` e as três gerações. |
| C02, C05, C08 | Identifique `attempt`. Em C05, enumere `checkpoint` com `partial-preparation`, `write-before-response`, `async-wait`, `partial-cleanup` e `after-delete-before-receipt`. Em C08, indique a `phase` da falha provocada. |
| C07 | Use `negative` para as pelo menos 20 contraprovas de recusa, com decisão booleana. |
| D01, D02, D06 | `pair` vincula a versão fraca, a versão forte e o subconjunto fraco que só verificava HTTP. |
| D03–D05 | Informe uma etiqueta `incident` por ocorrência real, única em sua ficha. D03 e D05 têm grupos disjuntos. D04 conta eventos para exatamente os incidentes de D03 em `main` e os de D05 em `ambiguous`. |
| D07 | `phase` com `preparation`, `transport`, `readback`, `runner` e `cleanup`. |
| E01, E03 | E01 recebe a amostra de desafio em `main` e mede omissões naturais separadamente em `natural`, para diagnóstico. E03 usa `kind` igual a `plan` ou `code`. |
| E04–E06 | E04 e E05 usam as mesmas etiquetas `revision`, únicas no recorte principal. E05 conta eventos adicionais em `challenge`. E06 conta eventos e exige `kind` com presença de `data` e `proof`. |
| F01, F02 | As duas usam `counterproof` com `challengeId` único, estável entre fichas, e `challenge` em `version`, `product`, `missing`, `repeat`, `duplicate`. A recusa correta vale `true`. F01 inclui `unexpected-import`, que conta importações extras ou trocadas. F02 observa créditos de cobertura em `main` e aprovações indevidas em `approval`. |
| F03, F04 | F03 informa `reviewer` com o ID do QA que fez a tarefa, `task` em `install`, `run`, `diagnose`, `trace-rule` e `system`. A população `mandatory-command` confirma os comandos obrigatórios por sistema. F04 informa `suite` para agrupar suas transições. |
| F06, F07 | `rule` usa os 15 IDs de bloqueio do [caderno de padrões](automacao-padroes.md), com ao menos três exemplos de cada. |

### Como vincular F01 e F02

Use o ID canônico da tentativa em cada oportunidade de F01 e informe
`labels.binding` e `labels.delivery` no recorte principal. O mesmo par
pode ter várias tentativas reais. F02 precisa de uma avaliação de cobertura
em `main` e uma avaliação de aprovação em `approval` para cada par
distinto, com as mesmas etiquetas vinculando as decisões a F01. A
ausência de uma decisão, de uma contraprova ou de avaliação na exposição de
F01 mantém F02 pendente. Qualquer crédito indevido comprovado reprova a
ficha.

## Como interpretar

Cada recorte publica a decisão `passed`, `failed` ou `pending`, além
das 51 fichas. As taxas incluem numerador, denominador fixado e exposição
sem resultado conclusivo. O denominador para contagem de eventos é a
exposição inspecionável. Exposições incompletas aparecem nas pendências,
e uma métrica sem resultado conhecido usa `null` como valor. Uma
contraprova de tolerância zero confirmada reprova mesmo com a amostra
incompleta. Os pisos usam os valores sem arredondamento e uma reprovação
obrigatória decide o recorte.

Um teste que falha no efeito previsto em uma entrega com defeito pode
pontuar em B02 e levar à rejeição daquela entrega. A promoção da suíte
e a recomendação de adoção exigem decisão humana e evidência externa
ao calculador. A equipe de avaliação verifica autenticidade das
referências, independência e cegamento dos revisores, condições do
experimento, integridade do manifesto, exaustividade dos inventários
e equivalência entre os recortes. O calculador reutiliza essas
adjudicações para as taxas simples. Ele verifica identidade de
populações ligadas fornecidas juntas. Os intervalos de confiança e
a comparação pareada de versões por sistema pertencem à campanha.
