# Laboratório reproduzível de missões

O objetivo é reconhecer recibos ausentes mesmo quando o histórico ainda mostra uma decisão correta. A [ADR 0047](../arquitetura/decisoes/0047-reconciliacao.md) separa essa verificação da medição funcional. Tudo fica em engenharia. Nenhuma conta de IA é necessária.

## Reproduzir em checkout limpo

Use Node 24 e o arquivo de dependências do repositório. Execute na raiz de uma cópia descartável sem medições anteriores. Separe um histórico por série. Um esquema desconhecido no histórico suspende o total (incompatible-ledger). Confira a origem e a versão antes de reimportar numa cópia limpa. Outros operadores da mesma versão bloqueiam a soma mesmo se a família ou a data mudar. Não versione os três JSON gerados na raiz. Descarte a cópia após a conferência.

```sh
npm ci
node --import tsx --test tests/unit/mission-paths.test.ts tests/unit/mission-events.test.ts tests/unit/mission-reconcile.test.ts tests/unit/mission-study.test.ts
node --import tsx --input-type=module -e "import {studySample} from './scripts/observatory/missions/sample.ts';import {writeFileSync} from 'node:fs';for(const [key,data] of Object.entries(studySample('caixas')))writeFileSync(key+'.json',JSON.stringify(data),{flag:'wx'})"
npm run measure -- missions import records.json
npm run measure -- missions import records.json
npm run measure -- missions reconcile manifest.json
npm run measure -- missions report B
npm run measure -- missions dashboard B
```

A segunda importação reconhece quatro duplicatas. Abra `artifacts/observatory/missions.html`. B soma 350 tokens e R soma 214. São contadores fictícios de dois turnos por missão. A soma de 564 inclui entrada 435, saída 86, leitura de cache 14 e gravação 29. Cada braço demonstra o positivo e o controle. Os valores 175 e 107 do painel dividem pelos dois casos corretos com prova. Para medir custo por defeito, divida apenas pelos positivos distintos comprovados e mantenha as despesas dos controles no numerador. Sem acerto ou telemetria suficiente a razão fica indisponível.

## Alterar uma variável

Em outra cópia limpa substitua `caixas` por `pontos` na geração. Confira a nova família em records.json e repita os comandos. O [adaptador sintético](../../scripts/observatory/missions/sample.ts) oferece estado, seis fluxos, injeção, contadores e reentrega. Para outro cenário, escolha nomes distintos e um ajuste inteiro diferente de zero com saldo para duas aplicações. O [simulador](../../scripts/observatory/missions/paths.ts) restaura o par em cada ação. O verificador calcula o esperado pelo estado inicial. Em proofs.json o terceiro fluxo mostra 107 e volta a 100 no positivo. No controle persiste 107. O vizinho continua em 50. Os exemplos não medem a capacidade de escolher um caminho.

O [teste integrado](../../tests/unit/mission-study.test.ts) retira os dois anexos R de uma cópia e restaura o manifesto. Confira missing-envelope, economic falso, tokens nulos e resultados funcionais preservados. O painel continua refletindo o histórico. A restauração devolve o total sem nova cobrança.

## Aplicar aos recibos

Importe o formato [de missões](medicao-operacional.md). No manifesto de uma série, environment identifica o ambiente e envelopes contém os [anexos](eventos.md). Em expected forneça para cada tentativa agent único, binding de eventBinding com o registro e o ambiente, events sem reentregas e turns. Obtenha contagens de recibos externos ao transporte auditado. Preserve protocolo, cliente, modelo, esforço, configuração, produto e entrega na série. Separe sondas, julgamento e engenharia. Registre ausências e tempos indisponíveis. O sinal de cada agente vale apenas para a linha. Confira sempre o resultado consolidado, corrija a primeira divergência e repita até a série inteira estar coerente. O campo economic da série indica apenas coerência dos tokens com o histórico. Confira separadamente autorização, dólares, relógio, origem, prova e completude do plano.

## Separar o conhecimento da medição

Para testar uma regra local, cadastre no conjunto sintético uma fonte com ID novo, organização, produto, componente, versão, origem, vigência, chave e valor. Autorize seu ID na consulta, aumente a revisão e revogue a fonte para conferir a abstenção. Consulte a [visão autorizada](../../src/context/knowledge/view.ts). Mantenha o acervo fora do contexto do operador. A recuperação experimental não integra este código. Para manter B, use o perfil de uso sem injeção adicional. O R simulado só existe nos dados do exemplo.
