# Diagnóstico de uma investigação funcional

O laboratório ajuda a separar três perguntas. O cliente carregou as instruções? A operação aconteceu? O efeito persistiu na entidade esperada? A [ADR 0050](../arquitetura/decisoes/0050-diagnostico.md) mantém esses dados na engenharia.

## Repetir sem IA

Em checkout limpo use Node 24 e execute na raiz do repositório.

```sh
npm ci
node --import tsx --test tests/unit/mission-diagnosis.test.ts tests/unit/mission-transition.test.ts tests/unit/mission-events.test.ts tests/unit/mission-reconcile.test.ts
node --import tsx --input-type=module -e "import {replayTransition} from './scripts/observatory/missions/transition.ts';const seed={entities:[{id:'a',owner:'u',value:7,credit:0},{id:'b',owner:'v',value:3,credit:0}],limit:20},read={step:'read'},tick={step:'advance'},apply={step:'apply',operation:{kind:'edit',actor:'u',target:'a',value:8}};console.log(replayTransition(seed,[read,apply,read,tick,tick,read],'lost-edit',2).diagnosis)"
```

O exemplo compara duas restaurações com um controle. A leitura imediata sozinha não comprova o resultado final. Compare as duas entidades após o segundo ciclo. Remova a última leitura e confira a lacuna de prova. Retire a injeção para conferir o controle. Após uma restauração, avalie apenas o último segmento. O índice do passo continua relativo ao roteiro inteiro.

Para acrescentar um cenário, escolha uma família diferente e escreva antes da injeção chamado, documentação vigente e trecho de implementação. Fixe versão, entidade, autorização, estado inicial, vizinho, orçamento e momento de consolidação. Registre o roteiro e o efeito aceito em uma área separada do operador. Use uma instância nova por braço. Teste recusa, controle saudável, variante, restauração e ausência de leitura. Uma simulação local não comprova persistência em banco real.

## Conferir uma missão

1. Congele o registro de entrada e o ambiente com eventBinding antes de coletar. Use os [eventos](eventos.md) e a [reconciliação](fase-3-1.md) existentes. Uma única raiz por solicitação externa basta quando o cliente fornece somente um contador consolidado. Registre chamadas internas como filhas, sem dividir nem duplicar os tokens.
2. Guarde o comprovante bruto na área privada. Compare a saída do executor com o retorno recebido pelo cliente. Para conteúdo, aplique também a [conferência de entrega](retomada-3-1.md). Um nome descoberto não prova leitura e uma leitura não comprova aplicação da regra.
3. Passe registro, envelope, expectativa e observações para diagnose. A expectativa fixa ambiente, modo, entidade, revisão e regras autorizadas. Use ids opacos de eventos no anexo. Observe separadamente descoberta, recebimento do corpo direto ou encaminhado, citação ou conduta, ação, controle e efeito após releitura. O controle pode anteceder a operação quando registra um estado inicial independente. Uma regra observada antes da chegada do corpo não demonstra uso da skill. Não atribua a uma sugestão o crédito de uma operação. O anexo não autentica os dados do produtor.
4. Leia o primeiro desvio e as lacunas. Uma etapa desconhecida limita o que se pode concluir. Em análise, a ausência de execução é esperada. Em execução, submeta as evidências funcionais ao juiz sem revelar o braço. Julgue o defeito mesmo se a cadeia de ativação estiver incompleta.

Ao estender o contrato interno, declare o novo tipo e seu validador juntos. Exercite o fluxo válido e uma regressão que troca somente o vínculo, a ordem ou a autorização. Verifique que a leitura do histórico original continua possível. Não inclua textos livres, dados de produtos, gabaritos ou credenciais nos eventos. Para desligar o diagnóstico, omita o anexo e preserve os recibos originais.

Para conferir recebimentos por mais de uma via e a sequência por produto, siga o [guia de recepção](recepcao.md).
