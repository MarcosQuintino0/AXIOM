# Aceite do laboratório operacional

[EXP-0058](../experiments/EXP-0058.md) · [Condições e orçamento](../baselines/aceite-laboratorio.md) · 22/12/2026

## Integridade do fechamento

Em uma cópia do ensaio de seis sessões da calibração anterior, retirar um registro antes de gerar o manifesto permitia emitir um resumo parcial. A diferença de quatro contra três oportunidades confirmadas se transformava em empate de três contra três. Os seis registros originais estavam presentes. O novo auditor externo exige a escala prevista, rejeita o conjunto incompleto e conserva o custo disponível para diagnóstico. Passaram 60 testes dessa etapa.

Uma falha de operação dentro de uma sessão não equivale a uma sessão inexistente. No piloto, uma chamada foi rejeitada, e 23 dos 179 roteiros aceitos para execução terminaram sem observação. Os agentes puderam corrigir o percurso dentro do orçamento. O fechamento contabilizou todas as 193 chamadas, verificou os comprovantes e confrontou os resultados com o serviço restaurado. Houve 180 verificações com observação, incluindo as repetições de confirmação, e 23 recusas reproduzidas. A recusa não recebeu crédito.

A revisão sem identificação dos grupos confirmou os valores e contestou uma afirmação de impacto no grupo A. Um saldo incorreto demonstrava risco de uma operação indevida. Não havia evidência de que a operação seguinte seria aceita. Conservar o desvio de saldo e retirar essa consequência da lista de fatos comprovados. A tabela conta as causas reproduzidas, não a aprovação irrestrita dos relatos.

A verificação técnica da interface usou Chromium nos dois aplicativos, incluindo recarga, reinício do serviço e restauração. Uma prova histórica separada reproduziu um erro de roteamento do kit entre as revisões `0c7435b` e `fedfc69`, com quatro controles preservados. É uma regressão conhecida dos autores. Não é uma descoberta cega.

## Piloto em dois aplicativos locais

| Grupo | Sessões | Desvios comprovados / oportunidades | Tokens com cache | Soma dos processos | US$ estimados |
| --- | ---: | ---: | ---: | ---: | ---: |
| A · Referência profissional com notas e scripts de ações | 10 | 8/8 | 498.081 | 248,08 s | 0,5957 |
| B · Skill, CLI e notas | 10 | 8/8 | 1.046.985 | 307,39 s | 0,8896 |
| C · Kit com filtro de memória experimental, somente retornos | 8 | 7/7 | 840.985 | 238,76 s | 0,6932 |
| R · Repetições de abertura | 2 | 1/1 | 88.134 | 44,72 s | 0,1106 |

O avaliador registrou 24 oportunidades com desvio, três decisões saudáveis e três inconclusivas compatíveis com a falta de regra. As 24 oportunidades correspondem a **oito causas distintas**, repetidas em grupos diferentes. Nenhum alerta indevido foi observado. A ativação da skill foi registrada nas 18 sessões de B e C. O piloto somou 2.474.185 tokens, US$ 2,2891 estimados e 838,94 segundos de processos. O tempo somado não é a duração de parede.

Frente a A, B preservou as causas e consumiu 110,2% mais tokens, 23,9% mais tempo e 49,3% mais dinheiro neste recorte. O percurso inclui o custo do adaptador e da CLI. Não identificar o custo de cada componente por subtração entre os totais dos grupos.

Nos oito retornos comparáveis, B consumiu 827.192 tokens, 248,14 s e US$ 0,7168, com 7/7 oportunidades confirmadas. A diferença para C é pequena e não demonstra aprendizado. A abertura compartilhada deve ser atribuída a cada estratégia ao estudar o custo acumulado, mas cobrada apenas uma vez na contabilidade do laboratório. A memória foi filtrada pelo operador em tópicos conhecidos. O trabalho humano e o custo de autoria e revisão não foram medidos.

## Clientes e decisão

Além das 30 sessões, quatro processos de instalação e quatro atendimentos de transição mantiveram os limites de tentativas. Os quatro atendimentos começaram sem conversa anterior, com notas autorizadas quando disponíveis. As 24 chamadas foram reconciliadas com os registros dos clientes. Nas duas sessões Claude, uma teve ativação solicitada e registrada. Na outra, de uso espontâneo, o cliente utilizou a interface do kit sem acionar a skill. Os recibos do Codex não atestam a leitura integral da skill nem informam o preço. A comparação econômica entre clientes fica bloqueada.

O laboratório passou a distinguir falta de evidência, falha de infraestrutura e perda de exploração. O piloto de desenvolvimento mostrou saturação nas causas escolhidas e não demonstrou vantagem competitiva do produto. Manter os casos usados fora da reserva, testar famílias inéditas e verificar a escolha de sequências em chamados com mais caminhos válidos. Acompanhamento humano, transferência a outros produtos e o placar de dez entregas permanecem sem conclusão.
