# Como detectar regressões no Acervo

A V40.1 separa três perguntas. O pacote ainda respeita os contratos conhecidos? A mesma busca continua entregando todas as evidências nas mesmas perguntas? O agente ainda decide corretamente? Cada resposta precisa de uma prova diferente.

## A cada mudança

Na raiz da AXIOM com Node 24 e dependências instaladas, execute a verificação aberta.

```sh
npm run --silent knowledge:benchmark -- --sentinel
```

A mesma bateria é exercitada por [um teste da suíte](../../tests/unit/knowledge-sentinel.test.ts). Está na suíte completa e nos planos de PR que incluem esse teste. Confira `totals`, os casos em `rows` e as interrupções. Uma exceção conta como falha. A bateria confere fontes múltiplas, vigência, autorização, sinônimos declarados, continuação, conflitos, evidência incompleta, tamanho e leitura curta. Inclui dois controles sobre os doze casos originais. Os casos são públicos. Não os use para estimar qualidade geral nem para confirmar uma estratégia nova.

## Antes de integrar uma mudança de busca

Registre as revisões completas de Git e congele os exercícios sintéticos de desenvolvimento, a versão do medidor, o perfil e o orçamento. Separe cópias limpas das duas revisões. Instale as dependências de cada cópia. Não misture o acervo de um cliente ou uma reserva com os exercícios abertos. Execute em cada raiz pela [fila do laboratório](fila-laboratorio.md). Guarde cada saída JSON em área privada fora do Git.

```sh
npm run --silent knowledge:benchmark -- --study
```

Para a [prova externa](medicao-conhecimento.md#comparação-v5-a-v10), acrescente `--external` e entregue os mesmos exercícios pela entrada padrão. Esse medidor técnico lê rótulos, mas a consulta recebe apenas a vista autorizada e a pergunta. Não use como operador cego. Use a mesma modalidade nos dois lados. Conserve os arquivos originais, confirme seus resumos de integridade e confira se as implementações de medição são compatíveis.

No checkout que contém a V40.1, forneça os dois relatórios inteiros por entrada padrão. Exemplo em PowerShell 7 com os SHAs e caminhos já definidos pelo responsável pela avaliação.

```powershell
if ($shaAntes -cnotmatch '^[0-9a-f]{40}$' -or $shaDepois -cnotmatch '^[0-9a-f]{40}$') { throw "SHA inválido." }
$par = @"
{"protocol":"knowledge-history/1",
 "baseline":{"revision":"$shaAntes","study":$(Get-Content -LiteralPath $antes -Raw -Encoding utf8)},
 "candidate":{"revision":"$shaDepois","study":$(Get-Content -LiteralPath $depois -Raw -Encoding utf8)}}
"@
$par | npm run --silent knowledge:benchmark -- --history
if ($LASTEXITCODE -ne 0) { throw "Conferir regressão ou falha de medição." }
```

A comparação aceita `knowledge-comparison/1` com até 300 casos, mesma população ordenada e mesmos tipos de caso. Recalcula os resumos. Compara a métrica `complete5` do perfil histórico V10 nos dois commits. V10 aqui identifica uma configuração de consulta com até cinco posições e 6.000 caracteres. Os outros perfis permanecem nos relatórios. A saída conta as lacunas em `gaps` fora de `total`. A existência de um trecho não comprova que a resposta seja suficiente. Uma amostra só com lacunas não permite essa comparação.

## Outras provas pareadas

Quando o laboratório usa outra tarefa ou outro orçamento, corrija os dois lados fora do executor. Para cada indicador prepare um objeto JSON com `protocol` igual a `knowledge-regression/1` e campos `baseline` e `candidate`. Cada lado contém apenas os quatro campos abaixo.

| Campo | O que informar |
| --- | --- |
| `revision` | SHA completo do Git em 40 caracteres hexadecimais minúsculos. |
| `corpus` | SHA-256 do mesmo manifesto congelado de entradas e critérios. |
| `policy` | SHA-256 da mesma regra de medição, incluindo perfil, seleção, escopo e orçamento. |
| `rows` | De 1 a 10.000 itens com `id` e `passed`. Cada ID é um SHA-256 estável de identificação do caso. O resultado é booleano. |

Forneça os hashes em hexadecimal minúsculo. Os dois lados precisam dos mesmos casos sem repetição, em qualquer ordem. Preserve toda tentativa, inclusive falhas. Não elimine casos só porque a resposta não chegou. Se não puder reconstituir uma população completa, declare a comparação pendente. Confira separadamente se os hashes e o número de linhas correspondem aos originais. O comando não acessa Git nem autentica o emissor. Não publique IDs ou hashes derivados de dados particulares.

```powershell
Get-Content -LiteralPath $comparacao -Raw | npm run --silent knowledge:benchmark -- --regression
if ($LASTEXITCODE -ne 0) { throw "Conferir regressão ou falha de medição." }
```

Os dois comparadores recebem um JSON UTF-8 de até 16.000.000 bytes, sem nomes de campos repetidos. Nunca combine os modos. Interprete os códigos de saída.

| Código | Decisão |
| --- | --- |
| 0 | Nenhuma perda individual no indicador comparado. Confira também as lacunas, o custo e os controles restantes. |
| 1 | Entrada inválida, comparação incompatível ou execução interrompida. Não trate como empate. |
| 2 | Ao menos uma perda ou falha na bateria aberta. Investigue o par antes de promover. |

Por exemplo, passar de 40 para 41 acertos com dois ganhos e uma perda gera código 2. A comparação não identifica o caso em público. Localize a divergência nos recibos privados. Uma diferença entre estratégias com fontes ou orçamentos diferentes merece relatório separado.

## Quando avaliar agentes

Se a mudança alcançar instrução, decisão, retomada ou uso das provas, faça uma campanha independente com orçamento explícito. Nas tarefas com data, confira que a mesma data chegou ao simulador, ao pedido do agente e à correção. Separe preparação, execução, lacre e correção. Use [a medição de desfechos](medicao-conhecimento.md#detectar-perdas-que-se-compensam-no-total) para veredito, ação, prova e falso alarme. Não pague por chamadas de modelo automaticamente na CI.

Preserve a [reserva independente](../criterios-excelencia.md). O [primeiro relatório](../../evals/results/2026-12-26-acervo-regressao.md) distingue os lotes corrigidos, os que só permitem comparar a entrega e os que exigem novos operadores.
