# Prova de efeito na investigação

A biblioteca `src/modules/investigation/effect/` comprova se uma ação produziu o efeito esperado, sem atribuir a causa por correlação. É opcional: a CLI, o guia e as decisões padrão não mudam. A decisão está no [ADR 0041](arquitetura/decisoes/0041-efeito.md).

## Modos

- **Exploração aberta** (`mode: 'open'`): sem chamado, a área escolhe três hipóteses padrão: sucesso HTTP com estado errado (`wrong-state`), atualização tardia (`late-update`) e ausência de fonte (`missing-source`).
- **Reprodução orientada** (`mode: 'guided'`): testa apenas a afirmação do chamado (`claim`).

Nos dois modos, o plano registra o controle saudável, o alvo observado, a releitura, o prazo e a hipótese alternativa. Também lista em `refutation` o que refutaria a conclusão.

## Execução

O integrador fornece três portas: `clock` (`now`, `sleep`), `reader.read(subject)` e `act()`. A biblioteca não abre conexões. A execução segue esta ordem:

1. Lê o controle. Se ele não estiver saudável, retorna `preparation-error` sem executar a ação.
2. Executa a ação uma vez e registra o status HTTP.
3. Relê o alvo a cada `pollMs` até coincidir ou até `deadlineMs`. A coincidência exige valor e tipo idênticos (`'10'` difere de `10`) e uma segunda leitura imediata, iniciada até o prazo. Se a segunda leitura perder o valor, a prova foi retirada e a espera continua.
4. Relê o controle. Se ele mudou, o ambiente não sustenta veredito.
5. Só então decide: `expected`, `defect` (sem coincidência confirmada no prazo e a última leitura do alvo, feita no prazo ou depois dele, mostra valor ou tipo diferente), `absence` (idem, com a fonte respondendo que o alvo não existe) ou `preparation-error` (`control-unhealthy`, `action-failed`, `source-unavailable`, `control-drift`, `clock-stalled`, `clock-overshoot`).

### Relógio que passa do prazo

Um relógio real pode dormir mais que o pedido. Assim, a leitura seguinte cai depois do prazo, sem nenhuma leitura no prazo exato.

- Se essa leitura coincide, ela não recebe crédito como `expected`. Ela também não vira `defect`: a última leitura dentro do prazo mostrava outro valor, mas nada mostra o estado no prazo. O resultado é `preparation-error/clock-overshoot`. A biblioteca não atribui defeito a um atraso do relógio.
- Se essa leitura ainda mostra valor errado ou ausência, o veredito `defect` ou `absence` se mantém. O fato citado tem o `atMs` real, maior que `deadlineMs`.
- Uma coincidência anterior ao prazo é creditada no instante real da leitura, mesmo com relógio impreciso.
- Um leitor lento pode cruzar o prazo durante uma leitura iniciada antes dele. Nesse caso, a biblioteca faz uma releitura imediata, sem espera, e o veredito usa essa releitura. Assim, `defect` e `absence` sempre se apoiam numa leitura iniciada no prazo ou depois dele. Se a releitura ainda começar antes do prazo, o relógio voltou e o resultado é `preparation-error/clock-stalled`.

Não há espera arbitrária. O único tempo de espera é o intervalo declarado, limitado ao prazo, pelo relógio injetado. Uma coincidência imediata encerra a espera.

A ausência verificável é uma resposta da fonte. Uma fonte que falha gera uma lacuna (`gap`), nunca uma ausência.

## Causa

A causa só é `confirmed` quando a sonda `cause.check` coincide, a alternativa `cause.alternative` responde e não coincide. Caso contrário, permanece `hypothesis`. Sem sonda, o relato diz `not-investigated` e só comprova o efeito.

## Saídas

- `buildReport` gera o relato do QA: regra, passos, esperado, observado, impacto, prova, causa confirmada ou hipótese, próximo passo e critérios de refutação. A prova traz o selo do recorte citado (`proof.slice`), os fatos citados e o selo do corpo inteiro do relato (`proof.digest`), incluindo veredito, observado e causa.
- `buildSlice` gera o recorte para o juiz: fatos relevantes, ausências verificáveis, situação de cada hipótese e selo SHA-256. Os fatos relevantes são o controle, a ação, as mudanças do alvo, a última leitura do alvo e as sondas de causa. A última leitura mostra até quando o alvo foi lido; num `defect` com relógio exato, ela tem `atMs === deadlineMs`.
- `diagnoseLoss(report, slice)` separa a perda no relato (`report-digest`, `report-field:*`, `report-missing:*`) da perda no recorte (`slice-digest`, `slice-missing:*`). Quando o relato cita outro recorte íntegro, o resultado é `report-slice`, e os IDs não são comparados. O diagnóstico distingue perdas nos campos verificados. A ausência de outros campos pode aparecer apenas como divergência do selo. O recorte precisa manter a ordem original das chaves para conferir o selo. Em particular, texto ou passos viram `report-field:*`, uma prova sem lista de fatos vira `report-missing:proof` e um recorte sem lista de fatos vira `slice-missing:facts`. Nesses casos, os IDs da lista perdida não são comparados.

Os selos podem ser recalculados por qualquer pessoa. Eles detectam perda e troca acidental de artefatos, não adulteração deliberada.

Em `preparation-error/source-unavailable`, a hipótese `missing-source` fica `supported`. Ela descreve o ambiente: nenhuma fonte autorizada respondeu. Ela não descreve uma regra do produto, por isso o próximo passo diz que nada se conclui do produto.

## Exemplo com missão sintética

```ts
import { diagnoseLoss, investigateEffect } from './src/modules/investigation/effect/index.js'

let time = 0
const states: Record<string, unknown> = {
  'order.2.status': { status: 'present', value: 'open' },
  'order.1.status': { status: 'present', value: 'pending' },
}
const { report, slice } = await investigateEffect(
  {
    mode: 'open',
    rule: 'Um pedido pago fica liquidado',
    steps: ['Abrir o pedido 1', 'Pagar o pedido 1'],
    impact: 'O cliente vê um pedido não pago',
    target: { subject: 'order.1.status', expected: 'settled' },
    control: { subject: 'order.2.status', expected: 'open' },
    deadlineMs: 1_000,
    pollMs: 250,
    alternative: 'A conciliação ainda não rodou',
  },
  {
    clock: { now: () => time, sleep: async (ms) => void (time += ms) },
    reader: { read: async (subject) => states[subject] },
    act: async () => ({ httpStatus: 200 }),
  },
)
// report.verdict === 'defect'; slice.hypotheses marca wrong-state como supported
diagnoseLoss(report, slice) // { report: [], slice: [] }
```

Em uma missão real do laboratório, `reader` usa a leitura já autorizada (API ou banco de teste) e `act` executa o passo do roteiro. Os identificadores e valores vêm da massa sintética. Integrações externas ficam fora desta fase.

## Limites

O resultado não é persistido nem selado em disco. Para isso, use o [reteste com efeito](arquitetura/decisoes/0017-efeito-reteste.md). A origem e a autorização das leituras continuam sendo responsabilidade do integrador. Uma atualização posterior ao prazo é tratada como defeito no prazo, sem afirmar que nunca ocorrerá. A exceção é a coincidência lida só depois do prazo por atraso do relógio, descrita acima.

Outros limites:

- O veredito usa a última leitura do alvo. Valores errados anteriores entram no recorte como mudanças, mas não alteram o veredito.
- O controle é lido antes da ação e depois da espera. Uma mudança do controle que volte ao valor saudável dentro da janela não é detectada.
- `atMs` registra o início de cada leitura. Uma leitura lenta pode refletir um estado posterior a esse instante; a releitura de confirmação precisa começar até o prazo.
- A sonda de causa e a alternativa leem sujeitos próprios, distintos do alvo, do controle e um do outro.

O motivo `clock-overshoot` também pode refletir lentidão da leitura. O responsável que fornece o relógio deve garantir progresso real e limitar o tempo da operação.
