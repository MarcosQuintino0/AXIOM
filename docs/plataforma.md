# Do pedido de investigação à entrega

Este guia descreve a branch develop. A tag V0.0.1 preserva a versão anterior. A execução é local e usa dados sintéticos. O cliente de IA escolhe as hipóteses, cria os planos e chama a CLI. O operador controla as instâncias, a massa e a revisão.

## Exercitar o ciclo em um comando

Depois da instalação indicada no README, execute `node examples/validated-cycle.mjs`. O exemplo monta um repositório Git temporário, sobe dois servidores locais com respostas sintéticas e verifica uma cobrança duplicada. Inclui reprodução, revisão ilustrativa por outra interface, chamado, reteste, teste permanente, execução da suíte e rascunho de notas. Os servidores são encerrados no fim. Abra o arquivo indicado em `dashboard`. Este exemplo é um teste de integração da plataforma, sem descoberta cega.

## Como orientar a investigação

Use `node src/cli.mjs --root PASTA COMANDO` a partir da raiz da plataforma. Os arquivos passados como argumentos são relativos ao diretório atual. Fontes e banco de dados pertencem à pasta da missão.

| Etapa | Comando | Critério |
|---|---|---|
| Entender o pedido | `brief`, `context`, `read` | Separar requisito, implementação e inferência |
| Estimar impacto | `impact` | Conferir relações no código e lacunas antes de priorizar |
| Escolher testes | `plan riscos.json`, `next` | Explicitar alternativas e reservar execuções para repetir falhas |
| Executar | `run plano.json`, `replay E1` | Conferir o resultado com uma regra observável |
| Revisar | `close relato.json`, `handoff F1`, `review parecer.json` | Uma segunda verificação pode confirmar, refutar ou ficar inconclusiva |
| Acompanhar o defeito | `bug F1`, `retest F1 reteste.json` | Identificar a versão e restaurar a massa |
| Evitar recorrência | `automate F1 teste.json`, `suite` | Exigir falha na versão original e aprovação na corrigida |
| Entregar | `release notas.json`, `dashboard` | Conferir rascunhos e evidências locais |

O [protocolo](../skills/qa-investigar/references/protocolo.md) descreve os formatos de entrada. Veja também [impacto](impacto.md), [experimentos](experiments.md) e [ciclo de correção](ciclo.md). As skills em `skills/` podem ser usadas individualmente. Uma missão tem um único escritor por vez.

## Orçamento e decisões

Com `plan`, a primeira chamada importa até 12 critérios de aceite e 16 riscos estimados disponíveis. Confira `omitted` para completar manualmente o planejamento. Use `auto:false` para escolher tudo. O limite é de 100 riscos por missão. Vincule os experimentos aos riscos pelo campo `risks`. Um teste pode tocar várias regras sem esgotar suas combinações. A contagem no painel se refere aos riscos registrados. Uma hipótese sem asserção observável continua sem verificação.

O comando `next` sugere prioridades, áreas e cotas por investigador conforme as divergências e o saldo. Na missão, `budget` aceita maxRuns, maxSteps, maxMinutes, maxAgents e maxTokens. O cliente decide se aciona especialistas. Os limites de execução são globais, a divisão entre agentes é uma sugestão. Um plano consome os passos reservados mesmo quando falha cedo. Para registrar consumo, use `usage arquivo.json` com totais cumulativos por agente, por exemplo `{"agent":"qa1","input":1000,"cached":700,"output":200}`. A entrada já inclui o cache. O limite de tokens atua entre execuções e depende da frequência de atualização do cliente. Sem telemetria o custo é desconhecido.

## Lotes e matrizes

`dispatch lote.json` executa até 30 experimentos em sequência. Envie `{"plans":[...]}` com um único risco por plano. Para variações, use o formato abaixo.

```json
{
  "template": {
    "risks": ["R1"],
    "hypothesis": "O campo aceita a quantidade permitida",
    "source": "Contrato de quantidade",
    "expected": "O valor é preservado",
    "alternative": "O controle pode ajustar o valor ao perder foco",
    "steps": [
      {"action":"fill","target":"#qtd","value":{"param":"q"}},
      {"action":"press","target":"#qtd","key":"Tab"},
      {"action":"assert","actual":{"target":"#qtd","property":"value"},"operator":"equals","expected":{"param":"q"}}
    ]
  },
  "cases": [{"q":"1"},{"q":"10"}]
}
```

O executor reordena os planos após cada resultado. Use `when:"divergence"` em um plano cujo risco tenha `after:["R1"]` para condicioná-lo à falha observada no antecedente. Em caso de erro técnico, verifique o servidor e a massa. Para continuar, reenvie o conteúdo original com `"resume":"B1"` na raiz. O ID está em `status` no campo batches. Só os itens ainda pendentes entram na fila. Um item iniciado pode ter escrito no servidor e precisa de conferência manual.

## Memória e acompanhamento

A biblioteca local exige `QA_MEMORY_DIR`, project e version. O comando `remember regra.json` usa o formato de knowledge do README. `recall "termo"` filtra por projeto, versão, prazo e revisão ainda válida. Revogar a revisão ou perder a evidência original impede o reaproveitamento. Missões com `blind:true` bloqueiam essa biblioteca.

`dashboard` grava um painel em .qa/dashboard.html. `watch` fornece uma URL temporária de loopback que atualiza o painel a cada oito segundos. Encerre com Ctrl+C. Os arquivos estáticos são retratos da geração. Gere-os novamente após novas decisões.

## Notas de versão

`release` usa o intervalo Git de impact. `release notas.json` aceita version e entries. Cada entrada informa type (new, changed ou fixed), text e changes com IDs reais do impacto. Para fixed, inclua finding (por exemplo F1). A CLI exige confirmação e reteste aprovado para aquela versão. O operador confere o vínculo semântico da mudança com o defeito e a identificação da versão instalada. Os arquivos .qa/release.md e .qa/release.json são rascunhos. A plataforma não publica nem envia mensagens.
