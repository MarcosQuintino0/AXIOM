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
3. Relê o alvo a cada `pollMs` até coincidir ou até `deadlineMs`. A coincidência exige valor e tipo idênticos (`'10'` difere de `10`) e uma segunda leitura imediata. Se a segunda leitura perder o valor, a prova foi retirada e a espera continua.
4. Relê o controle. Se ele mudou, o ambiente não sustenta veredito.
5. Só então decide: `expected`, `defect` (valor ou tipo diferente até o prazo), `absence` (a fonte respondeu que o alvo não existe) ou `preparation-error` (`control-unhealthy`, `action-failed`, `source-unavailable`, `control-drift`, `clock-stalled`).

Não há espera arbitrária. O único tempo de espera é o intervalo declarado, limitado ao prazo, pelo relógio injetado. Uma coincidência imediata encerra a espera.

A ausência verificável é uma resposta da fonte. Uma fonte que falha gera uma lacuna (`gap`), nunca uma ausência.

## Causa

A causa só é `confirmed` quando a sonda `cause.check` coincide, a alternativa `cause.alternative` responde e não coincide. Caso contrário, permanece `hypothesis`. Sem sonda, o relato diz `not-investigated` e só comprova o efeito.

## Saídas

- `buildReport` gera o relato do QA: regra, passos, esperado, observado, impacto, prova (fatos citados e selo), causa confirmada ou hipótese, próximo passo e critérios de refutação.
- `buildSlice` gera o recorte para o juiz: fatos relevantes (controle, ação, mudanças do alvo, sondas de causa), ausências verificáveis, situação de cada hipótese e selo SHA-256.
- `diagnoseLoss(report, slice)` separa a perda no relato (`report-digest`, `report-field:*`, `report-missing:*`) da perda no recorte (`slice-digest`, `slice-missing:*`).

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

O resultado não é persistido nem selado em disco. Para isso, use o [reteste com efeito](arquitetura/decisoes/0017-efeito-reteste.md). A origem e a autorização das leituras continuam sendo responsabilidade do integrador. Uma atualização posterior ao prazo é tratada como defeito no prazo, sem afirmar que nunca ocorrerá.
