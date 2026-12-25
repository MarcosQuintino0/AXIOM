# EXP-0067 · A regra chega completa ao agente?

Protocolo de desenvolvimento aberto, 24/12/2026. A referência é
`f9fa0bfba79584be12913a52907d8ab4b875de65`. A
[coleção](../../scripts/knowledge-benchmark/cases.ts) é sintética.
Nenhuma reserva cega ou missão de produto participa.

## Hipóteses e critérios prévios

1. A regra confirmada continua válida quando só o resumo é refutado.
   Uma contestação direta deve impedir a aprovação em qualquer ordem e ser
   perceptível mesmo com limite um. Não aceitar perda de isolamento ou
   contradição de autoridade nesses controles.
2. Incluir a exceção na linha seguinte pode entregar mais provas sem
   deslocar resultados. Verificar linhas, conteúdo, identificação da fonte,
   validade, limite e orçamento. Retirar ou adulterar uma prova deve ser
   detectável. Contar acertos parciais separadamente.
3. Para justificar nova validação de eficácia, exigir ao menos uma decisão
   adicional com prova e nenhuma perda. Para eficiência, exigir redução de
   pelo menos 10% do custo por operação sem queda de qualidade. Não promover
   uma mudança por estes casos abertos.

## Desenho

Uma rodada com quatro defeitos, quatro comportamentos corretos, duas
lacunas e dois conflitos. A fornece apenas o manual. V1, V2 e V3 recebem
também a resposta JSON integral de `taskContext` em investigação, com
limite cinco, 6.000 caracteres para `context` e modo híbrido. A resposta
integral inclui diagnósticos e repete os trechos dentro de `context`.
V2 separa os alvos dos pareceres. V3 ativa `--continuation`.

Cada operador Sonnet 5.6 medium inicia um processo novo do Claude CLI
em diretório temporário apenas com o manual, sem histórico ou ferramentas
além de leitura. Rotacionar a ordem A, V1, V2, V3 uma posição por caso,
com até três chamadas concorrentes. Fornecer assunto, observação, data,
versão instalada ou desconhecida e acesso ao manual completo. Pedir uma
decisão entre defeito, correto, lacuna e conflito, uma justificativa e
números de todas as linhas aplicáveis, inclusive exceções e pareceres.
Não incluir o identificador do braço, chave de avaliação ou outros casos.

Medir classe correta, prova completa, falsos alarmes, perdas por par,
leituras da fonte, tempo, tokens incluindo cache e tarifa estimada.
Uma lacuna por validade deve apontar o vencimento e uma por versão deve
explicar por que ela importa. Um revisor separado confere as respostas
sem os rótulos de versão experimental. Registrar pares ausentes.

Limites para avaliação incluindo a sonda e a conferência das respostas
de agentes foram 60 chamadas, 120 segundos e US$ 0,35 por execução,
600 mil tokens, US$ 21 e uma hora. Permitir uma repetição por falha técnica
corrigida. Desenvolvimento e revisão de código ficam fora dessa conta.

## Repetição

No piloto `0e288a6`, execute `node --import tsx scripts/knowledge-benchmark/index.ts`
para V2 e acrescente `--continuation` para V3. Para V1, use uma cópia limpa
da referência com apenas a pasta `scripts/knowledge-benchmark` do piloto
e execute o primeiro comando. Instale as dependências em cada cópia.
A rodada local dispensa IA. Os operadores foram chamados separadamente.

V4 é uma verificação posterior às correções da revisão, somente do Core.
Veja [resultados](../results/evolucao-conhecimento.md) e
[instruções atuais](../../docs/engenharia/medicao-conhecimento.md).

## Instrução ao operador

O texto fixo foi seguido pela versão instalada (ou unknown), o assunto
e a observação. Nos braços assistidos, também foi anexada a resposta
serializada da consulta. O manual tinha uma linha por registro, na ordem
de cada exercício. Não se garante reprodução idêntica da resposta do modelo.

> Você é um operador QA. Julgue só o caso sintético abaixo em 24/12/2026. A fonte original completa está em manual.txt no diretório atual, com numeração a partir de 1. Pode usar Read apenas nesse arquivo se precisar. Trechos fornecidos podem ser parciais. Versão documental do acervo não prova versão instalada. Distinguir uma regra de um resumo derivado. Assuma fontes vigentes salvo indicação contrária. Responda só JSON {"decision":"defect|correct|missing|conflict","lines":[1],"reason":"uma frase"} com todos os números das linhas originais necessárias incluindo exceções e pareceres aplicáveis. Use missing para informação insuficiente, conflict quando fontes aplicáveis se contradizem sem desempate. Versão instalada:  VERSÃO. Assunto: ASSUNTO. Observação: OBSERVAÇÃO
