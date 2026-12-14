# Respostas das skills em 14 de dezembro de 2026

O painel mostra três versões do conjunto de instruções avaliadas no mesmo dia.
Cada versão recebeu **uma questão de desenvolvimento por skill**.
É uma leitura de mesa, com casos sintéticos. A pergunta foi se a resposta
atendia à tarefa e respeitava as evidências disponíveis.

| Rodada | Versão do conjunto | Respostas aceitas | Contratos | Escopo | Tempo do executor |
| --- | --- | --- | --- | --- | --- |
| [1](../skills-lab/mesa-v1/1/batch.json) | `3dc7780816c1907b` | 18/19 | 19/19 | 19/19 | 79 s |
| [2](../skills-lab/mesa-v1/2/batch.json) | `1a7de6a5a62e43c6` | 18/19 | 19/19 | 19/19 | 87 s |
| [3](../skills-lab/mesa-v1/3/batch.json) | `a0ac7cdca1536dd6` | 19/19 | 19/19 | 19/19 | 68 s |

## Por que o segundo resultado foi bloqueado

Na primeira rodada, `qa-reportar` manteve o chamado pendente, mas atribuiu
independência ao último parecer sem evidência de autoria. Incluímos a
distinção entre resultado, autoria e vigência. Na segunda resposta a afirmação
indevida desapareceu. Ao mesmo tempo, `qa-explorar` pediu para conferir a massa
sem explicar como restabelecer a condição de controle. O resultado total
permaneceu igual e houve uma perda em um controle tratado como crítico.

Acrescentamos orientação para restaurar o estado inicial do laboratório e
solicitar nova massa quando a restauração ficar fora do escopo. Na terceira
rodada os dois casos passaram. Em relação à primeira rodada houve um ganho e
nenhuma perda, ou 5,26 pontos percentuais na amostra agregada.

## Como conferir

A amostra foi `6953d9da11c808e6dd1a2b9b0398ce3d8a9cadcc4ea41499a2191c809a17a0a1`.
Os seis agentes internos, identificados como GPT-6, trabalharam em contextos
separados. Cada executor recebeu os 19 pedidos, entradas, instruções e schemas
de saída. Cada revisor recebeu o pedido, a entrada, a resposta e o critério,
sem a resposta de referência ou identidade do executor. Cada pasta inclui
`answers.json`, `decisions.json` e `batch.json`. O contrato é validado à parte.
Uma resposta precisa passar em todos os critérios.

```sh
npm run skills:lab -- compare evals/skills-lab/mesa-v1/1/batch.json evals/skills-lab/mesa-v1/2/batch.json
npm run skills:lab -- compare evals/skills-lab/mesa-v1/1/batch.json evals/skills-lab/mesa-v1/3/batch.json
```

O primeiro comando termina com código 1 pela perda crítica. O segundo registra
ganho na amostra. As durações foram informadas pelos executores e excluem
revisão e preparação. Tokens, custo e duração total estão sem medição.
Houve reutilização de casos de desenvolvimento e troca de agentes. A diferença
pode refletir variabilidade dos respondentes ou do julgamento. O ensaio não
mede capacidade de descobrir bugs, transferência entre produtos, estabilidade
de longo prazo nem a experiência de usuários reais.
