# Recuperação de uma investigação

A primeira pergunta após uma interrupção é se a execução chegou a gravar um
resultado verificável. Em uma pasta de QA, consulte `status`, o plano com
`evidence E1 plan` e, se houver resultado, `evidence E1`. Confira o identificador
real da tentativa. Preserve a pasta original antes de tentar qualquer restauração.

- Se houver `error`, confira o passo e as observações anteriores. Corrija a
  condição do laboratório e confira o orçamento e os possíveis efeitos das ações
  anteriores antes de solicitar `replay E1`. A repetição executa o plano inteiro
  e consome outra tentativa.
- Se houver `interrupted` sem resultado, o plano pode ter sido salvo antes de
  uma ação com efeito no laboratório. Confira o estado do produto antes de
  decidir sobre uma nova execução. Na retomada de um lote, use o identificador
  e os planos originais. A reconciliação mantém a tentativa interrompida.
- Se faltar um arquivo ou o conteúdo estiver corrompido, guarde os bytes que
  restaram. Nos testes abaixo, a restauração depende de uma cópia íntegra
  disponível. Sem ela, registre a lacuna e preserve as limitações do relato.

## Matriz de falhas e evidências

| Condição simulada | Sinal que o teste exige | Retomada e preservação | Testes |
| --- | --- | --- | --- |
| Chromium encerrado depois de ler o título | A leitura seguinte retorna `error`. A evidência mantém o título e o log, sem captura de tela inventada. | Após reabrir o navegador, `replay` passa com o mesmo plano. | [Execução](../../tests/integration/recovery-runtime.test.ts) |
| A API local encerra a conexão sem responder | A ação `api` registra erro. A comparação seguinte continua pendente. | A API volta a responder e uma segunda tentativa verifica o valor. | [Execução](../../tests/integration/recovery-runtime.test.ts) |
| Arquivo SQLite declarado e ausente | A consulta registra `ENOENT` e mantém o arquivo ausente. | O laboratório fornece o banco sintético e o mesmo plano verifica o valor. | [Execução](../../tests/integration/recovery-runtime.test.ts) |
| JSON de entrada truncado | O comando rejeitado registra erro e preserva hipóteses, execução e plano anteriores. | A próxima execução usa o próximo identificador livre. | [Arquivos da sessão](../../tests/integration/recovery-workspace.test.ts) |
| Sessão truncada ou registros inválidos | A leitura preserva os bytes recebidos, registra a tentativa em `attempts.jsonl` e libera o bloqueio. | Restaurar a cópia íntegra do estado mantém o identificador e o histórico anterior. O arquivo de tentativas conserva o erro. | [Arquivos da sessão](../../tests/integration/recovery-workspace.test.ts) e [validação da sessão](../../tests/integration/session.test.ts) |
| Resultado ausente ou alterado | `close` rejeita um achado que depende desse resultado. A sessão fica aberta, sem relatório ou guia parcial. | A cópia original permite o fechamento. Até um espaço adicional muda o hash. | [Arquivos da sessão](../../tests/integration/recovery-workspace.test.ts) |
| Processo encerrado logo após reservar uma execução | O processo deixa o bloqueio e uma reserva com plano, sem resultado. | `status` recupera o bloqueio órfão. A CLI recusa o replay incompleto e uma nova execução preserva a reserva. | [Processo filho](../../tests/integration/recovery-workspace.test.ts) |
| Interrupção de lote antes da reserva, após a reserva ou após gravar o resultado | O lote distingue item em andamento, resultado salvo e trabalho pendente. | A retomada reconcilia o item uma vez e respeita o orçamento restante. | [Retomada de lotes](../../tests/integration/team-resume.test.ts) |
| Leituras concorrentes, escrita concorrente e bloqueio órfão | Uma escrita concorrente falha, leituras aguardam até o limite e a recuperação preserva o novo proprietário. | O histórico registra as leituras concluídas sem perder atualizações nem repetir a ação. | [Concorrência](../../tests/integration/parallel-read.test.ts) |
| Documento incompleto e duas regras conflitantes | Uma linha ausente gera `rule-invalid`. Só a regra com referência disponível permanece no grafo. | Após restaurar a linha, o conflito volta a ficar aberto com valor, arquivo, linha e hash de cada fonte. | [Documentos](../../tests/integration/recovery-workspace.test.ts) e [regras](../../tests/unit/intelligence-refactor.test.ts) |

Nos três casos de falha do ambiente, a primeira tentativa permanece sem
verificação concluída e sem chave de falha funcional. Depois do replay, o
teste compara os bytes do resultado inicial, o vínculo entre as duas tentativas
e o orçamento. Uma terceira execução é recusada pelo limite de duas tentativas.

## Como reproduzir

Prepare Node 24, as dependências e o Chromium conforme os
[padrões de engenharia](padroes.md). Execute na raiz do projeto.

```sh
npm run build
node --import tsx --test --test-concurrency=1 "tests/integration/recovery-*.test.ts" tests/integration/session.test.ts tests/integration/team-resume.test.ts tests/integration/parallel-read.test.ts tests/unit/intelligence-refactor.test.ts
```

Os testes usam diretórios temporários, arquivos sintéticos e serviços locais.
O teste do Chromium fecha o navegador real do laboratório em um passo
controlado. O teste de interrupção encerra apenas o processo filho da
investigação sintética. A matriz cobre essas condições específicas. Falhas
físicas de disco, perda de energia e restauração automática de backups ficam
fora desta verificação.
