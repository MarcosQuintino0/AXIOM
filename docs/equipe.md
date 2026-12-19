# Equipe, eficiência e aprendizado

Use `node src/cli.mjs --root PASTA COMANDO` após instalar as dependências do README. O modelo roda no cliente. A plataforma não armazena chaves nem compra créditos. Uma missão tem um escritor por vez. Para múltiplas análises, cada trabalhador propõe um plano, e o coordenador executa os planos em série no mesmo estado.

## Quando uma tarefa precisa esperar

Se a segunda verificação exige o sucesso da primeira, declare `requirements` na missão. O trecho abaixo exige que R1 comprove o estado indicado pelo manual antes de reservar R2. Substitua os identificadores pelos riscos do plano e use os passos completos de R1. A contagem de `position` começa em 1.

```json
{
  "requirements": [{
    "parent": "R1",
    "child": "R2",
    "source": "Manual, seção Estado",
    "position": 1,
    "steps": [{"action":"assert","actual":{"target":"#estado"},"operator":"equals","expected":"Ativo"}]
  }]
}
```

Depois de `plan`, consulte `pulse`. A lista `deferred` mostra qual risco aguarda prova, qual pré-requisito o impede e o motivo. Distribua apenas `available`. A última execução de cada antecessor precisa ter passado com a mesma fonte, os mesmos passos e prova da asserção para o risco indicado. Uma nova reserva do antecessor suspende a liberação. Em uma cadeia, repita verificações intermediárias que ficaram anteriores à nova prova.

O campo `after` continua orientando a prioridade. Sem `requirements`, a distribuição segue o comportamento anterior. O controle vale para `pulse`, `team` e `orchestrate`. Em execução avulsa, confira as dependências antes de agir. Inclua a identidade do objeto nas verificações quando ela importar.

Uma nova tentativa que inclua o risco invalida a prova anterior, mesmo quando só verifica outro risco. Uma dependência inválida bloqueia a distribuição até corrigir a missão. A equipe pressupõe um único escritor e verifica a prova no início da execução.

Cada chamada a `orchestrate` pede no máximo uma proposta por pré-requisito. Se for necessário repetir os mesmos passos, examine a tentativa anterior, restabeleça as condições autorizadas e reserve o risco novamente. Em `team`, inclua `"refreshPrerequisite":true` no pedido de execução, a justificativa em `note` e o plano exigido. Só vale para uma prova pendente. Os limites de tentativas e orçamento continuam valendo.

## Primeira leitura e decisões

`orient` carrega a missão e o guia curto. A alternativa completa é `brief`. Leia uma ação com `actions api,assert` e um resumo com `digest E1`. O resumo traz os IDs das observações, a falha, o tempo e os riscos. O arquivo original permanece disponível por `evidence E1`, ou `evidence E1 3` para um passo específico. Uma resposta mais curta pode gerar novas consultas. Compare os tokens reais antes de escolher o modo padrão.

Use [qa-coordenar](../skills/qa-coordenar/SKILL.md) depois de `plan`. O comando `pulse` informa a próxima ação por especialidade, tarefas ativas, decisões compartilhadas e saldo. A escolha combina título, área, prioridade, dependências, falhas anteriores e orçamento. Há especialistas de negócio, concorrência, persistência, interface, experiência e serviço. A tarefa recebe effort high ou xhigh. A missão pode indicar os modelos em `models.standard` e `models.deep`. O padrão é gpt-6.2-sol. O cliente confirma disponibilidade e informa o consumo real. O parâmetro `budget.maxAgents` vale 1 por padrão.

O comando `team` recebe JSON por arquivo ou entrada padrão. Uma reserva dura até cinco minutos, limitada pelo tempo da missão. Os planos precisam de uma hipótese, esperado, alternativa, fonte e passos do executor.

```json
{"action":"claim","agent":"qa1","risk":"R1"}
```

```json
{"action":"execute","agent":"qa1","id":"T1","note":"Validação pelo contrato de exibição","plan":{"hypothesis":"O cadastro informa o estado real","source":"Manual, seção Estado","alternative":"Dados da sessão antiga","expected":"Ativo","steps":[{"action":"assert","actual":{"target":"#estado"},"operator":"equals","expected":"Ativo"}]}}
```

A liberação usa `{"action":"release","agent":"qa1","id":"T1","note":"Dados insuficientes"}`. O executor evita passos idênticos já tentados na sessão. Use `replay` para uma repetição intencional. Consulte o estado do produto antes de retomar uma escrita interrompida. A CLI permite continuar com run e dispatch fora da equipe. As cotas de divisão guiam o coordenador e o saldo global vale para todos. As execuções de comparação consomem o mesmo saldo sem entrar na sequência E1, E2.

### Adaptador programático

Um cliente Node pode usar o adaptador abaixo a partir da raiz deste repositório após `npm run build`. `propose` é fornecido pelo cliente responsável por iniciar agentes. Recebe uma cópia da atribuição com excertos e decisões breves. Deve retornar `{plan,note,usage:{input,cached,output}}`. Com limite de tokens a medição é obrigatória neste adaptador. As chamadas de modelos já iniciadas podem ultrapassar a cota. Os próximos experimentos respeitam o saldo atualizado.

```js
import {withRun} from './dist/core/store.js'
import {orchestrate} from './dist/modules/team.js'
import {runExperiment} from './dist/tools/browser.js'
export const coordinate = (root,propose) =>
  withRun(root,'orchestrate',ctx=>orchestrate(ctx,{propose,runner:runExperiment,rounds:3}))
```

## Custos

`usage` recebe totais cumulativos por agente no formato do [guia de plataforma](plataforma.md). Em `review` use o mesmo identificador opcional `issue` para manifestações do mesmo problema confirmado. Sem ele a unidade é o achado local. `cost` informa medições, erros, comandos, repetições evitadas, precisão entre relatos decididos e tokens por problema confirmado. A ausência de consumo ou de confirmações não equivale a custo zero.

Para calcular preço, o operador pode declarar em mission.json `pricing` com currency, input, cached e output. São valores não negativos por milhão de tokens de entrada nova, cache e saída. A fórmula usa a entrada total menos o cache. Sem tarifa o valor fica indisponível. Uma única tarifa pressupõe os mesmos preços para todos os agentes. Para modelos com preços diferentes, use os registros por agente e as tarifas respectivas fora da sessão.

## Central de investigações

A central é um comando do operador. O parâmetro root aponta para a pasta pai das sessões. Configure um arquivo JSON com caminhos relativos, por exemplo `{"sessions":["venda/target","compra/target"],"live":false}`. Use `node src/cli.mjs --root C:\QA-sessoes center selecao.json`. O comando gera qa-center.html na pasta pai e atualiza o dashboard local das sessões escolhidas. Com live true abre uma URL de loopback com caminho aleatório e atualização a cada oito segundos. Encerre com Ctrl+C. Os filtros afetam as linhas. Os totais abrangem todas as sessões disponíveis. Uma missão com relatório adulterado é sinalizada como indisponível. Use somente pastas locais confiáveis, sem dados de produção.

## Aprender sem contaminar a avaliação

Use o [guia do laboratório](laboratorio.md) para preparar sessões independentes. A triagem descrita aqui avalia uma proposta de mudança. Para interpretar a descoberta de defeitos em vários sistemas, consulte os [critérios de excelência](criterios-excelencia.md).

Ao encerrar, entregue o resumo da investigação, as limitações e as provas permitidas. Mantenha exemplos privados no ambiente autorizado.

## Como conferir o resultado de qa-coordenar

Ao usar [qa-coordenar](../skills/qa-coordenar/SKILL.md), anote cada entrega, a fonte autorizada e a pendência. Se pedirem análise, regressão e cobertura, responda aos três pontos. A recomendação de teste não libera uma suíte. Na [consulta local](consulta-local.md), confira produto e entrega antes de usar histórico. Falha da ferramenta deixa a prova pendente. Só pergunte ao QA quando faltar uma decisão dele.

Na retomada, confira a identidade da tentativa e o recibo antes de qualquer efeito. Se a ação puder ter ocorrido sem recibo, suspenda a repetição até reconciliar. Se a prova sumir, preserve o achado e retire o crédito de detecção. Confira a [classificação atual](deteccao-demonstrada.md) mesmo quando o resumo do cliente disser algo diferente. O ensaio com releitura adicional ficou fora do fluxo instalado.
