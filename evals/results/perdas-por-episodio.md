# O que os investigadores deixaram de testar nas rodadas 44 a 52?

Em equipamentos, **cinco das seis investigações perderam o mesmo defeito**. Os investigadores chegaram à devolução de peças. Faltou testar uma devolução sem nova avaria quando o histórico já tinha avarias. Os registros publicados não indicam por que descartaram ou deixaram de considerar essa combinação.

Essa é a única comparação de exploração livre com perdas neste recorte da [validação V9](../../docs/validacao-v9.md). Os outros estudos ajudam a separar escolha, execução e prova. A [retrospectiva geral](retrospectiva-investigacao.md) inclui outros períodos. Episódios repetidos nas duas páginas contam uma vez.

## A diferença entre testar o fluxo e revelar o erro

Na rodada [50](../../docs/validacao-v9.md#rodada-50--uma-edição-muda-o-resultado-da-próxima-ação), havia duas avarias acumuladas. Após devolver uma peça boa, o sistema com defeito mostrou zero. A versão corrigida preservou as duas. Começar com zero não permitiria distinguir os resultados nessa devolução.

| Par | Instalada 43.1 | Proposta 47.1 | Condição que faltou |
| --- | --- | --- | --- |
| a | Perdeu | Perdeu | A segunda devolução também tinha avaria |
| b | Perdeu | Perdeu | Os dois testes somaram avarias. O caso sem avaria ficou de fora |
| c | **Acertou** com duas avarias, depois devolução sem avaria | Perdeu com devolução sem avaria a partir de zero | Na proposta, faltou histórico com avarias |

São três pares de uma família dentro de doze pares de quatro sistemas, com até cinco ensaios, 80 passos e 15 minutos por investigação. No alvo de equipamentos a instalada acertou 1/3 e a proposta 0/3. Em produção editorial e coleta de recicláveis, ambas acertaram 3/3 em cada sistema. O quarto sistema era controle.

**Por que a dica não explica a diferença?** Nenhum dos 12 planos da proposta reuniu os movimentos exigidos para a nova dica. A entrega foi 0/12. O histórico permite discutir tanto a forma do plano quanto as condições de ativação. Não identifica um efeito do texto da dica. Os erros técnicos e os limites de passos da rodada também não estão associados individualmente às cinco perdas.

## Que outra explicação cabe nos dados?

A classificação usa a [fase 3.4, seção 7](../../docs/engenharia/fase-3-4.md#7-fechamento-e-transição). A escolha de dados entra em “caminho”. A primeira diferença observada orienta a análise, mas pode ter várias causas.

| Rodada e tarefa | Primeira lacuna observada | Evidência e limite | O que ajudaria a distinguir as causas |
| --- | --- | --- | --- |
| [44](../../docs/validacao-v9.md#rodada-44--que-combinação-vale-a-pena-testar-primeiro) · Prever até quatro entradas sem receber respostas | Caminho. Em reservas de sala, todos variaram a duração. Faltou mantê-la e conferir a taxa. | As previsões das 72 entradas escolhidas estavam corretas. Em reservas, os roteiros acertaram 5/9 e 6/9. São repetições sobre as mesmas regras. | Alternativas registradas antes da escolha e o motivo para ocupar as quatro vagas. |
| [46](../../docs/validacao-v9.md#rodada-46--quais-testes-revelaram-regressões-reais) · Primeira escolha sem adaptação | Conhecimento ou caminho em cadastro. Execução em parte das operações de tempo. | Em 14 de 19 famílias nenhuma estratégia revelou diferença. O contrato genérico não identificava regiões especiais. A interface era parcial. A proposta teve 102 respostas incompatíveis, contra 30 da instalada. | Distinguir regra disponível, chamada aceita e chance de reagir. O agregado não localiza a causa de cada perda. |
| [48](../../docs/validacao-v9.md#rodada-48--duas-boas-hipóteses-ficaram-escondidas-por-uma-chamada-incompatível) · Retomar previsões da 46 | Execução. Duas previsões de uma investigação já existiam antes da recusa. | O operador ajustou a forma da chamada mantendo os dados e as previsões. A revisão confirmou dois defeitos. As 72 respostas relativas ao formato da chamada na 46 vieram de 24 entradas em três versões, sem 72 perdas independentes. O placar original fica preservado. | Verificar se o próprio agente retomaria a hipótese quando pudesse reagir à recusa. |
| [50](../../docs/validacao-v9.md#rodada-50--uma-edição-muda-o-resultado-da-próxima-ação) · Explorar equipamentos | Caminho. Faltou combinar os dois estados mostrados acima. | Os passos revelam a condição ausente. Compreensão da regra, prioridade e orçamento continuam como explicações possíveis. | Comparar a condição prevista no plano, o que foi executado e o estado relido. |

## Quais tentativas já foram feitas?

- A simulação da rodada [45](../../docs/validacao-v9.md#rodada-45--vale-trocar-uma-suspeita-por-uma-condição-que-ficou-de-fora) reutilizou 36 planos das rodadas 29 e 44. Trocar um caso para ampliar categorias e desempatar por pares reduziria a média de 23 para 19,75 acertos em 27 na referência da 44. O cálculo pressupõe previsões corretas. Ele avalia uma troca específica de entradas.
- Nas rodadas [47](../../docs/validacao-v9.md#rodada-47--quando-o-estado-mantém-o-mesmo-nome) e [49](../../docs/validacao-v9.md#rodada-49--como-preservar-uma-hipótese-quando-a-chamada-é-recusada), as orientações apareceriam em 8 de 70 sessões e em 8 ensaios de 7 sessões, respectivamente. São projeções sobre registros antigos. Uma falha local de instalação no preparo da 49 fica fora da contagem de perdas.
- Na rodada [51](../../docs/validacao-v9.md#rodada-51--qual-decisão-depende-de-um-resultado-que-já-conferimos), o primeiro risco alto foi tentado em 74 das 94 sessões das séries 32, 42 e 50. Havia ao menos dois riscos altos empatados em cada sessão. Tentar um risco não garante que os dados escolhidos revelariam o erro. A pergunta da 51.1 apareceria em 36 das 59 sessões reconstituídas.
- A rodada [52](../../docs/validacao-v9.md#rodada-52--que-informação-precisa-sobreviver-à-próxima-ação) verificou a entrega do texto sobre valor atual e acumulado. Reutilizou as cinco perdas da 50. A comparação de descoberta entre 51.1 e 52 ficou em aberto neste recorte.

## Como tentar refutar a hipótese de escolha de dados

A condição decisiva é fácil de reconhecer depois de conhecer o defeito. A hipótese verificável é mais restrita. **A combinação que preservaria o histórico já estava descrita no plano, mas se perdeu entre o plano e a ação?**

A rodada 50 já teve leitura independente da intenção inicial e dos passos. Uma releitura só acrescentaria informação se existissem planos detalhados, autorizados e separados do gabarito. Nenhum registro privado foi aberto nesta retrospectiva.

1. Dois leitores sem identificação da estratégia ou do alvo extraem, de cada plano e execução, o estado anterior, a mudança, o valor previsto e a leitura posterior. Lacunas ficam como desconhecidas.
2. Após fixar as duas leituras, um avaliador confronta as condições extraídas com o critério da família. Distingue condição planejada e executada, planejada e ausente da execução, ou ausente de um plano completo. Esta última categoria não permite afirmar o que o agente pensou.
3. Relatar concordância e quantas das cinco perdas tinham a combinação explicitamente prevista e sem execução. Usar o acerto como controle. Se a combinação já constava na maioria das perdas, investigar a passagem do plano à execução antes de sugerir novas instruções. Se foi executada, conferir a leitura e a prova.

Interromper se faltar autorização, houver exposição do alvo ou não for possível vincular planos e passos. Divergências sem solução ficam indeterminadas. Sem maioria documentada, manter a causa aberta. Mesmo uma maioria só orientaria o diagnóstico dessa família.
