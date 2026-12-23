# Referência da CLI do QA Intelligence

Gerada a partir dos despachantes da CLI e do contrato de regressão. Use `npm run docs:generate` para atualizar esta página e `npm run docs:check` para conferir a cópia versionada. As descrições dos argumentos ficam em `scripts/documentation/usage.ts`.

## Como chamar

Use `qa` na instalação ou `node src/cli.mjs` após `npm run build` no checkout. Informe `--root PASTA` antes do comando. Essa opção muda a raiz da missão. Caminhos de arquivos JSON passados como argumento são relativos ao diretório de trabalho. Os colchetes indicam argumentos opcionais. E1 e F1 representam identificadores existentes.

## Comandos fora de uma missão

| Comando e argumentos | Finalidade |
| --- | --- |
| `qa --version` | Exibe a versão do pacote. |
| `qa actions [ações]` | Filtra a referência por até oito nomes separados por vírgulas. |
| `qa automation modo entrada [opções ...]` | Decide sobre automação, gera testes, diagnostica resultados e avalia uma entrega de QA. |
| `qa center seleção.json` | Reúne sessões em um painel. Use a pasta pai como raiz. |
| `qa help` | Mostra o protocolo de investigação. |
| `qa performance ETAPA --missao missao.json` | Teste de performance local: conferir, mapear, medir, diagnosticar, comparar e relatorio. |
| `qa product pedido` | Prepara a sequência de skills, o contexto local e os recibos do produto autorizado. |
| `qa product-data SELETOR [--trace]` | Consulta uma fonte local habilitada pelo operador, sem escrever nem executar testes. |
| `qa product-map modo arquivo.json [pedido.json] [acesso.json] [token] [origem=pasta ...]` | Consulta critérios, mantém o índice privado, vincula riscos e gera inventário ou mapas HTML e PDF. |
| `qa product-sync` | Importa o arquivo local de Sprints no acervo autorizado com o modo operacional ativo. |
| `qa seguranca ETAPA --missao missao.json` | Teste de segurança defensivo: validar, mapa, varrer, triagem, rajada, navegador e relatorio. |
| `qa skill` | Exibe as instruções de qa-investigar. |

## Comandos de sessão

Use uma [missão local autorizada](../laboratorio.md) com dados sintéticos e área de QA separada. Alguns comandos exigem uma sessão fechada ou evidência anterior. Consulte o [protocolo](../../skills/qa-investigar/references/protocolo.md), as [ações](../experiments.md) e o [ciclo de um achado](../ciclo.md).

| Comando e argumentos | Finalidade |
| --- | --- |
| `qa assist --stdio [--plan ARQUIVO]` | Conecta um cliente MCP local. Como alternativa, use --config claude ou --config codex para obter a configuração de consulta. |
| `qa automate F1 [dados.json]` | Gera uma regressão para o achado. |
| `qa brief` | Reúne habilidade, missão, protocolo e ações. |
| `qa bug F1 [dados.json]` | Prepara um chamado a partir de um achado confirmado. |
| `qa close relato.json` | Fecha a investigação e gera o relatório. |
| `qa compare [comparação.json]` | Compara versões ou consulta o histórico. |
| `qa context [termos] [caracteres]` | Seleciona por relevância. Para chaves literais nas fontes locais use qa context --batch termos.json ou qa context --batch --stdin para vários lotes na mesma missão. |
| `qa cost` | Apresenta custos e uso registrados. |
| `qa critic` | Aponta lacunas de investigação. |
| `qa dashboard` | Obtém um retrato da sessão. |
| `qa diagnose [consulta.json]` | Relaciona evidências a explicações candidatas. |
| `qa digest [E1]` | Resume evidências de uma execução ou da sessão. |
| `qa dispatch lote.json` | Coordena um lote de experimentos. |
| `qa evaluate avaliação.json` | Compara os pares adjudicados de uma proposta. |
| `qa evidence E1 [plan, passo ou delta:1:3]` | Lê o plano, resultado ou passo, ou compara valores de dois passos da mesma execução. |
| `qa experiments --stdin` | Executa um plano relativo à raiz da missão ou reprodução por linha, com navegador novo. |
| `qa explore campanha.json` | Explora cenários declarados dentro da cota. |
| `qa graph [consulta.json]` | Representa relações observadas nas fontes. |
| `qa handoff F1` | Prepara a passagem para revisão independente. |
| `qa impact [termos]` | Analisa alterações e riscos funcionais. |
| `qa knowledge regra.json` | Exporta uma regra confirmada. |
| `qa learn proposta.json` | Registra uma hipótese de melhoria após o fechamento. |
| `qa map mapa.json` | Atualiza a cobertura de regras e evidências. |
| `qa mission` | Mostra a missão e seus limites efetivos. |
| `qa next` | Consulta prioridades e saldo. |
| `qa orient` | Mostra o roteiro inicial e a missão validada. |
| `qa plan plano.json` | Registra riscos e ordena os próximos casos. |
| `qa predict [consulta.json]` | Prioriza hipóteses que exigem confirmação. |
| `qa preflight experimento.json` | Confere o plano e estima o saldo sem reservar uma execução. |
| `qa pulse` | Resume as atribuições e observações da equipe. |
| `qa read arquivo [linha]` | Lê uma fonte declarada na missão. |
| `qa recall [termos]` | Busca regras elegíveis para a versão. |
| `qa release [versão.json]` | Prepara notas de versão. |
| `qa remember regra.json` | Registra uma regra na biblioteca autorizada. |
| `qa replay E1` | Repete um plano registrado. |
| `qa retest F1 [dados.json]` | Registra o reteste do chamado. |
| `qa review parecer.json` | Registra a conclusão do revisor. |
| `qa run experimento.json` | Reserva e executa os passos do experimento. |
| `qa sources --stdin` | Consulta arquivos, chaves exatas ou perguntas por linha, revalidando a missão a cada pedido. |
| `qa status` | Consulta o estado da sessão. |
| `qa suite [suíte.json]` | Seleciona regressões ou executa a seleção em massa sintética explícita. |
| `qa team equipe.json` | Coordena propostas e atribuições de especialistas. |
| `qa tool-usage` | Resume frequência, tempo interno e reuso das ferramentas na missão. |
| `qa usage consumo.json` | Registra o uso acumulado por agente. |
| `qa watch` | Abre o painel local com atualização contínua. |

## Contrato público de regressão

A exportação `qa-intelligence/regression` expõe `runRegression`. A entrada `RegressionInput` tem estes campos.

- `baseUrl: string`
- `steps: readonly Record<string, unknown>[]`
- `outDir?: string`

## Exemplo verificável

Na raiz do checkout, após o build, crie uma pasta vazia de QA chamada exemplo-cli fora do repositório, ao lado dele. Salve os dois arquivos na pasta de QA. O ensaio usa uma pasta temporária equivalente e não chama o navegador nem acessa a URL.

**mission.json**

```json
{
  "mode": "explore",
  "environment": "lab",
  "authorized": true,
  "url": "http://127.0.0.1:3456",
  "prompt": "Conferir o total da fatura sintética",
  "budget": {
    "maxRuns": 2,
    "maxSteps": 8,
    "maxMinutes": 5
  }
}
```

**plano.json**

```json
{
  "auto": false,
  "risks": [
    {
      "title": "Total da fatura",
      "reason": "Conferir arredondamento",
      "priority": "high",
      "area": "form"
    }
  ]
}
```

```sh
node src/cli.mjs --root ../exemplo-cli --version
node src/cli.mjs --root ../exemplo-cli help
node src/cli.mjs --root ../exemplo-cli skill
node src/cli.mjs --root ../exemplo-cli actions assert
node src/cli.mjs --root ../exemplo-cli mission
node src/cli.mjs --root ../exemplo-cli plan ../exemplo-cli/plano.json
node src/cli.mjs --root ../exemplo-cli next
node src/cli.mjs --root ../exemplo-cli status
```

Confira a versão do pacote, o protocolo, a skill e a descrição de assert. A missão deve manter seus limites. Em plan e next, o risco R1 deve aparecer com prioridade alta e duas execuções disponíveis. Em status, R1 deve constar em candidates e runs deve continuar vazio.

## Escopo experimental

As [propostas experimentais](../governanca/experimentos.md) e os [planos futuros](../planos-futuros/excelencia.md) não garantem funcionalidades disponíveis. Os comandos learn e evaluate registram propostas e seus pares avaliados. A inclusão de uma proposta exige evidência e revisão.

O controle executa somente o exemplo acima. Nas demais páginas, confere referências locais, nomes de comandos explícitos e sintaxe dos blocos JSON. Links externos, execução de serviços e a validade das hipóteses de investigação ficam fora desta verificação.
