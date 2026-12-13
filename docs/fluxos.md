# Mapa de fluxos funcionais

Um risco pode registrar a transição que precisa ser investigada, os efeitos que devem ser observados e as estratégias pertinentes. Use os estados e eventos do produto. Declare cada efeito de forma que uma asserção consiga distingui-lo.

Entrada de exemplo para `plan`

```json
{
  "auto": false,
  "risks": [{
    "title": "Reserva de estoque ao confirmar pedido",
    "reason": "Uma reserva incorreta afeta os pedidos seguintes",
    "priority": "high",
    "flow": {
      "from": "Pedido em rascunho",
      "event": "Confirmar pedido",
      "to": "Pedido confirmado",
      "effects": ["Saldo disponível reduzido", "Quantidade reservada persistida"],
      "strategies": ["state", "boundary", "conservation"]
    }
  }]
}
```

As estratégias disponíveis são `boundary` (limites), `state` (estados), `reuse` (alocação, liberação e novo uso), `order` (sequências), `conservation` (grandezas preservadas), `representation` (representações), `concurrency` (operações simultâneas), `integration` (efeitos entre componentes) e `visual` (comportamento da interface).

Inclua `probes` na entrada de `run` para vincular um efeito a uma asserção da execução. Os índices do efeito e do passo começam em 1. Cada fluxo admite até 12 efeitos. A estratégia precisa constar no fluxo e o risco precisa constar em `run.risks`. Cada passo admite um vínculo e deve asserir um valor lido do produto no próprio passo ou observado antes dele.

```json
{
  "risks": ["R1"],
  "hypothesis": "Um pedido novo reserva a quantidade solicitada",
  "expected": "O pedido de duas unidades deixa três disponíveis",
  "source": "Regra de disponibilidade do pedido",
  "alternative": "A disponibilidade exibida ignora a reserva registrada",
  "steps": [
    { "action": "api", "url": "/pedidos/42", "saveAs": "pedido" },
    { "action": "assert", "actual": { "ref": "pedido", "path": ["body", "saldoDisponivel"] }, "operator": "equals", "expected": 3 }
  ],
  "probes": [{
    "risk": "R1", "effect": 1, "role": "control", "strategy": "state",
    "condition": "Pedido recém-confirmado de duas unidades com cinco disponíveis antes da confirmação",
    "step": 2
  }]
}
```

- `control` estabelece a referência quando a asserção passa.
- `challenge` varia a condição do fluxo. O contraste exige outra execução, uma condição distinta e uma mudança nos passos sem asserções que precedem a observação. Mudar apenas o valor esperado preserva a preparação da execução.
- `confirmation` verifica de novo a condição associada à divergência, na mesma estratégia, em execução posterior. A reprodução exige falha com o mesmo operador e os mesmos valores observado e esperado. O papel original é preservado em um `replay`. Registre um novo `run` com o papel de confirmação para vincular a observação correspondente.

`schedule` retorna `flows.next` com o efeito, o papel, a estratégia e a condição a explorar. A fila considera a prioridade do risco, as divergências relacionadas, as estratégias ainda sem contraste e as confirmações pendentes. Uma tentativa técnica preserva a necessidade de observação. O próximo passo pode mudar depois de cada resultado.

No relatório, `flows.total` conta os efeitos cadastrados, `flows.observed` conta os efeitos com alguma asserção válida alcançada e `flows.unresolved` conta os efeitos com lacunas de controle, contraste ou confirmação. Cada tentativa mostra o ID da execução, o passo, o papel, se a asserção foi alcançada e o desfecho. `pending` indica uma asserção que a execução deixou para trás. `technical` indica que houve um erro ou uma condição técnica que invalida a observação alcançada. Uma divergência confirmada continua sendo evidência para revisão. A revisão do relatório preserva as lacunas mesmo depois do encerramento da fila.
