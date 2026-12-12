# Mapa e revisão da investigação

Use `plan` para cadastrar os riscos `R1`, `R2` e assim por diante. Use `map` para registrar a origem das regras, as hipóteses consideradas e a escolha do próximo experimento. Comece pelas expectativas de maior impacto e reserve parte das tentativas para retomar asserções interrompidas e examinar classes de entrada ainda abertas.

`qa map` aceita um JSON UTF‑8 na entrada padrão ou um arquivo JSON como argumento. Envie `{}` para consultar o mapa. Envie somente as listas que deseja acrescentar. As IDs seguem a ordem de cadastro e podem ser referenciadas no mesmo lote. Exemplo após `plan`.

```json
{
  "rules": [{
    "statement": "Uma alteração salva aparece na próxima leitura",
    "source": "guia.md:42",
    "priority": "high",
    "status": "approved",
    "reason": "O guia da versão descreve a leitura posterior"
  }],
  "hypotheses": [{
    "rules": ["C1"],
    "risks": ["R1"],
    "statement": "A leitura posterior ainda exibe o valor inicial",
    "alternative": "A tela conserva apenas estado temporário",
    "discriminator": "Leia o registro em uma sessão nova após salvar um valor distinguível"
  }],
  "decisions": [{
    "subject": "Q1",
    "action": "prioritize",
    "considered": ["R2"],
    "reason": "A leitura incorreta afeta outras operações que consomem o registro"
  }]
}
```

`rules` gera IDs `C`. A prioridade padrão é `medium`. Use `candidate` para uma expectativa ainda em exame e `approved` com justificativa quando a fonte ou uma propriedade necessária sustentar a regra. Uma decisão `approve` pode aprovar uma regra candidata mais tarde. `hypotheses` gera IDs `Q` e aceita ao menos uma regra ou risco. Para aproveitar um `run` anterior, informe `run: "E1"` e os campos `statement`, `alternative` e `risks` podem vir do plano existente. `decisions` gera IDs `D` e aceita `approve`, `prioritize`, `defer`, `discard` e `resume`. `subject` identifica a regra, hipótese, risco ou experimento. `considered` registra as outras opções avaliadas e `review` pode apontar para uma revisão `V`.

Após `run`, confira `digest E1` e use `links` para associar a regra à hipótese, à condição testada e aos índices das asserções. Um vínculo gera ID `L`. O papel pode ser `control`, `challenge` ou `confirmation`. A lista `assertions` pode ficar vazia para registrar uma tentativa observacional.

```json
{
  "links": [{
    "rule": "C1",
    "hypothesis": "Q1",
    "run": "E1",
    "role": "challenge",
    "condition": "Leitura em sessão nova depois de alterar um valor existente",
    "assertions": [4]
  }]
}
```

O mapa verifica os hashes de `plan.json` e `result.json`, confere os índices e distingue `reached`, `checked` e `unchecked` para cada vínculo. `checked` requer uma asserção sobre dados observados na aplicação, conforme o mesmo critério de `run`. O vínculo e a aprovação continuam sendo decisões do investigador. Confirme o mérito de um achado pelo fluxo de reprodução e revisão.

## Revisão adaptativa

Rode `qa critic` sem argumentos após uma rodada curta e antes de fechar. A revisão registra as lacunas por tipo e mostra até oito prioridades, com IDs para consulta em `map`, `digest` ou `evidence`. Identifica, entre outros casos, riscos sem teste, asserções interrompidas, experimentos desvinculados, regras sem verificação, falta de controle contrastante e divergências que precisam de isolamento. O saldo de tentativas, ações, tempo e tokens acompanha o próximo passo. Com saldo esgotado, use as lacunas para documentar o fechamento. O host pode pedir uma segunda opinião com a revisão e os trechos de evidência pertinentes.

Use `decisions` com o ID `V` e a justificativa ao mudar de direção. Ao retomar, consulte o mapa e o `digest` das execuções citadas. Compare a hipótese com uma explicação alternativa e varie uma condição por experimento. Para repetir uma operação que escreve dados, restaure as precondições. Para recuperar uma asserção interrompida, preserve preparações já válidas e isole a verificação pendente.

## Estado e métricas

O registro fica em `.qa/state.json`, em `coverage` com `schema: 1` e as listas `rules`, `hypotheses`, `decisions`, `links` e `reviews`. Cada revisão preserva o orçamento, as contagens e os últimos IDs de execução e decisão conhecidos naquele momento. Para obter o estado atual, use `qa map` com `{}` ou `coverageCounts(ctx)` no motor.

| Contagem de regras | Critério |
| --- | --- |
| `cataloged` | Enunciado e fonte registrados pelo investigador |
| `approved` | Aprovação explícita com justificativa |
| `planned` | Hipótese associada |
| `attempted` | Ao menos um experimento vinculado explicitamente |
| `verified` | Regra aprovada com uma asserção de produto alcançada e válida, incluindo divergências |
| `divergent` | Regra verificada com ao menos uma divergência em asserção de produto |
| `contrasted` | Regra aprovada com controle bem-sucedido e variação verificada em planos distintos, na mesma hipótese |

Use essas contagens como cobertura amostral. A taxa de descoberta de defeitos exige um conjunto elegível conhecido e a contagem de confirmações do fluxo de revisão.

## Planejar combinações

Envie ao comando `map` uma consulta isolada como a seguinte, com rótulos de classes definidos a partir do contrato.

```json
{"matrix":{"factors":{"estado":["novo","salvo"],"canal":["tela","API"],"valor":["normal","limite","zero"]},"exclude":[{"estado":"novo","valor":"zero"}],"tried":[{"estado":"novo","canal":"tela","valor":"normal"}],"limit":3}}
```

Cada sugestão maximiza localmente o número de pares adicionais entre fatores. O algoritmo considera apenas linhas completas válidas. Use de 2 a 8 fatores com 2 a 12 opções distintas, até 4096 combinações brutas e de 1 a 30 sugestões. A ordem dos fatores e opções desempata. Use `tried` somente para condições observadas. A projeção mede os pares possíveis se todas as sugestões forem exercitadas. Não altera o mapa, não garante detectar interações de três fatores e não verifica o comportamento. Para cada suspeita, isole a variável em um controle e confira o efeito final.

## Recuperação de evidências e custo

Em missões compactas o crítico detalha somente a primeira recomendação e mantém as demais resumidas. O histórico integral fica no mapa. Após uma asserção divergente, o campo `offline` do resumo reavalia comparações consecutivas sobre valores já capturados. A primeira ação diferente de asserção encerra essa análise. Nenhuma escrita é repetida. Uma observação em falta, uma leitura viva do navegador ou rede incompleta não gera uma comparação posterior. Esses sinais não contam como asserções executadas nem aprovam regras. Confirme em um novo plano com controle antes de registrar um relato.
