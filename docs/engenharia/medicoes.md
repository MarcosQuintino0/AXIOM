# Orçamento de agentes e medições locais

Use `npm run measure` para conferir o custo previsto antes de uma campanha e registrar o que aconteceu. Os comandos leem contadores fornecidos pelo responsável, não chamam modelos e não enviam dados pela rede. Use identificadores e resultados sintéticos. A aprovação no arquivo registra uma decisão já tomada pelo responsável. A ferramenta não concede autorização nem interrompe gastos em um serviço externo.

## Antes de executar

Salve um plano em `artifacts/plano.json`. Os valores abaixo são fictícios. Informe a mesma moeda para todos os agentes e preços por milhão de tokens, com até seis casas decimais. Inclua o coordenador e cada agente que possa gerar custo. Se houver várias chamadas ao mesmo agente, use o total previsto para todas elas.

```json
{
  "id": "round-1",
  "approved": true,
  "currency": "BRL",
  "maxTokens": 1270,
  "maxCost": 0.0034,
  "agents": [
    {
      "agent": "author",
      "model": "synthetic-one",
      "input": 1000,
      "cached": 400,
      "output": 50,
      "pricing": { "input": 2, "cached": 1, "output": 4 }
    },
    {
      "agent": "reviewer",
      "model": "synthetic-two",
      "input": 200,
      "cached": 100,
      "output": 20,
      "pricing": { "input": 5, "cached": 2, "output": 10 }
    }
  ]
}
```

Execute `npm run measure -- validate artifacts/plano.json`. A validação não grava uma campanha. Um retorno diferente de zero impede o início. No exemplo, os agentes usariam 1.270 tokens e o custo esperado seria R$ 0,0027. A reserva necessária é de R$ 0,0034, pois a aprovação considera a tarifa mais alta entre entrada comum e entrada em cache para todo o volume de entrada previsto.

- O total de tokens soma entrada e saída. O cache já faz parte da entrada.
- O custo multiplica os tokens novos pela tarifa de entrada, os reaproveitados pela tarifa de cache e os gerados pela tarifa de saída. A soma é dividida por um milhão.
- Os dois limites valem para a campanha inteira. O custo máximo admite até 12 casas decimais. A comparação usa inteiros nessa escala. As quantidades de cada agente são estimativas para validar o plano inicial.
- Antes de ampliar o volume, o número de chamadas ou a equipe, reavalie o consumo acumulado mais o previsto e obtenha aprovação para qualquer aumento dos limites. A CLI não monitora a campanha em tempo real.

## Depois da campanha

Salve os resultados em `artifacts/resultado.json`. `startedAt` usa UTC com segundos ou milissegundos. Use a duração total de relógio, incluindo sobreposição de agentes. Informe apenas defeitos já confirmados por revisão independente.

```json
{
  "id": "round-1",
  "startedAt": "2026-12-14T11:22:33Z",
  "durationMs": 920,
  "startupMs": 30,
  "volume": 45,
  "peakRssBytes": 2048,
  "storageBytes": 1024,
  "usage": [
    { "agent": "author", "input": 300, "cached": 90, "output": 10 },
    { "agent": "reviewer", "input": 200, "cached": 100, "output": 20 },
    { "agent": "author", "input": 1000, "cached": 400, "output": 50 }
  ],
  "confirmedIssues": ["A", "A", "B"],
  "quality": { "passed": 42, "total": 45, "criticalRegressions": 1 }
}
```

```sh
npm run measure -- record artifacts/plano.json artifacts/resultado.json
npm run measure -- history
```

O registro conserva os campos reconhecidos em `artifacts/measurements/campaigns/`. Os contadores de cada agente são cumulativos na ordem informada. A ferramenta rejeita recuos e usa a última leitura de cada agente para evitar cobrança dupla. Recusa um identificador de campanha repetido. Use uma nova identificação para uma nova rodada. O histórico revalida os dados e separa os totais por agente, modelo e moeda.

No exemplo, o autor consumiu R$ 0,0018 e o revisor R$ 0,0009. Os 500 tokens de cache correspondem a 41,67% dos 1.200 tokens de entrada. Há dois defeitos distintos na campanha. Cada um custou em média R$ 0,00135, 635 tokens e 460 ms. Os valores por defeito incluem o custo de toda a equipe. Os identificadores repetidos são deduplicados dentro da campanha. A ferramenta não verifica por conta própria o veredicto de cada defeito.

**Qualidade e custo devem ser lidos juntos.** Embora a campanha esteja dentro do orçamento, o exemplo registra uma regressão crítica entre os indicadores de qualidade. Não recomende a versão pela economia. Ao comparar rodadas, preserve protocolo, volume, dificuldade, versões e critérios. Confira também confirmação independente e falsos positivos, quando disponíveis.

### Quando faltam dados

| Situação | Leitura |
| --- | --- |
| Agente sem leitura | `unmeasuredAgents` indica a lacuna. Totais de tokens e custo ficam em `null`. |
| Entrada e saída conhecidas, cache ausente | Os tokens continuam mensuráveis. O custo completo e a fração de cache ficam em `null`. Consulte `unpricedAgents`. |
| Leitura parcial | `knownTokens` e `knownAmount` indicam subtotais observados. Sem nenhuma leitura válida para o indicador, ele permanece em `null`. |
| Sem confirmação informada | `distinct` fica em `null`. Uma lista vazia significa zero confirmações. Em ambos os casos, os valores por defeito ficam em `null`. |
| Tempo, memória, volume ou qualidade ausentes | Os indicadores correspondentes ficam em `null`. Zero exige uma medição explícita. |

O comando `record` preserva medições válidas mesmo se indicarem estouro do limite ou custo incerto. Retorna código 1 quando `budgetStatus` é `exceeded` ou `unknown`. A leitura `within` informa apenas a situação do orçamento medido. Registros inválidos são rejeitados antes da gravação.

## Desempenho com volumes crescentes

Execute `npm run measure -- benchmark`. O protocolo `form-signals-v1` chama o [classificador de formulários](../../src/tools/form-signals.ts) em três processos independentes por volume, um de cada vez. Cada processo repete oito condições sintéticas de contraste, ponteiro, recorte, teclado e visibilidade. A qualidade exige a sequência esperada de motivos em cada controle. Uma divergência conserva o relatório e produz código de saída 1.

O arquivo datado em `artifacts/measurements/benchmarks/` guarda versão do Node, plataforma, início, duração total da rodada, amostras e medianas. Cada amostra registra o tempo desde a origem do relógio do processo até o carregamento das dependências, o processamento com verificação, a duração até a gravação do JSON, o pico de memória residente do processo em bytes e o tamanho do JSON produzido. A saída temporária dos controles é apagada após a medição.

### Observação local em 14 de dezembro de 2026

Windows x64, Node 24.11.1, início às 04h57min11s UTC. A rodada durou 1.664,31 ms incluindo a abertura dos nove processos. Cada coluna temporal traz a mediana de três amostras por volume.

| Controles por processo | Inicialização | Processamento | Duração | Pico de memória em bytes | JSON em bytes | Sequências corretas |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 125,343 ms | 0,494 ms | 127,082 ms | 72.065.024 | 5.992 | 300/300 |
| 1.000 | 131,127 ms | 1,637 ms | 135,017 ms | 72.130.560 | 61.157 | 3.000/3.000 |
| 10.000 | 130,639 ms | 7,548 ms | 143,389 ms | 72.114.176 | 620.282 | 30.000/30.000 |

A inicialização dominou o tempo nestes volumes. A medição anterior na mesma máquina registrou processamento de 0,319, 1,187 e 5,742 ms. Essa oscilação desaconselha limites rígidos de desempenho com uma única rodada. O pico inclui o Node e o carregador TypeScript. As 33.300 verificações por rodada repetem oito cenários, sem navegador ou modelo. Não permitem estimar descoberta de bugs, uso de memória de uma aplicação completa ou custo real de IA.

## Uso em TypeScript

Importe `validateBudget` e `summarizeCampaign` do [módulo de campanha](../../scripts/measurements/campaign.ts). A primeira função lança erro antes da execução se a aprovação, os preços ou os limites forem inválidos. A segunda recebe plano e resultado, revalida os dados e devolve as métricas sem gravar arquivos. Para persistir, use `saveCampaign` e `campaignHistory` do [módulo de histórico](../../scripts/measurements/history.ts). Os [testes de contrato](../../tests/contracts/measurements.test.ts) cobrem os limites e as ausências.

## Quando o cache não foi medido

O campo `minimumAmount` usa o preço de entrada mais baixo para os tokens de
origem desconhecida e soma o custo observado de saída. Se até esse piso
exceder o orçamento, o estado será `exceeded`. A cobrança total continua
desconhecida. Um piso abaixo do limite não comprova que o orçamento foi respeitado.
