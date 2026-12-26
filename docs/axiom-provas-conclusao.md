# Quando a AXIOM conclui e quando deixa sem conclusão

Vale para as investigações do Mercado Demo feitas por agentes reais. O agente escreve os casos e o motor executa. A conclusão depende do registro do laboratório e das regras aprovadas, não só da opinião de quem escreveu o caso.

## O resultado esperado também é conferido

O motor calcula, pelos passos do caso, o que as regras do produto pedem. Um exemplo: uma venda cancelada tem uma única solicitação de estorno, qualquer que seja o número de cancelamentos.

| O que aconteceu                                                                           | Como o caso termina         |
| ----------------------------------------------------------------------------------------- | --------------------------- |
| O esperado segue as regras e o obtido não                                                 | Falhou                      |
| O esperado segue as regras e o obtido também                                              | Passou                      |
| O esperado contraria as regras                                                            | Sem conclusão, com o motivo |
| As regras não definem o resultado, como uma palavra exata do histórico, e houve diferença | Sem conclusão, com o motivo |

Se uma verificação do caso comprova um defeito, ele continua como falha, mesmo que outra verificação esteja errada. O relato avisa qual delas não conta. Um defeito fora da regra citada também continua valendo.

A tabela de execuções mostra a comparação original. Por isso, uma execução pode aparecer como "Falhou" em um caso sem conclusão. No plano e no resultado, os valores desse caso aparecem sem cor de acerto ou de erro.

## Para aprovar, os casos precisam demonstrar a regra citada

Tocar no assunto da regra não basta. Buscar "Loja Sul" quando a observação diz "Loja Sul" não mostra que a busca ignora maiúsculas. O motor confere, no conjunto dos casos do executor, se apareceu a condição que a regra descreve:

| A regra ou o critério fala de                | O que precisa aparecer em algum caso                                                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Busca sem diferenciar letras                 | Uma busca em minúsculas por trecho salvo em maiúsculas e outra no sentido contrário. Uma busca só pode mostrar as duas |
| Busca pela observação                        | Uma busca que encontra a venda por um texto da observação                                                              |
| Período                                      | Uma venda na data inicial e uma na data final. Data no meio não conta                                                  |
| Saldo depois da edição                       | O saldo de uma venda que foi editada                                                                                   |
| Saldo ou extrato depois do estorno           | O saldo de uma venda cancelada                                                                                         |
| Limite de um estorno por pagamento (FIN-018) | Uma única solicitação depois de repetir o cancelamento, e o valor integral de volta                                    |
| Cancelar solicita o estorno uma vez          | Uma única solicitação depois do cancelamento, e o valor integral de volta                                              |
| Histórico do cancelamento                    | As linhas do cancelamento e da solicitação de estorno                                                                  |
| Comprovante                                  | Um comprovante depois de um único pedido                                                                               |
| Parcelas                                     | Parcelas de valores diferentes. Com valores iguais, a ordem não aparece                                                |
| Telefone com ramal                           | Um telefone com ramal salvo e lido de volta                                                                            |
| Texto da observação                          | O texto salvo e lido de volta                                                                                          |

- As condições podem vir de casos diferentes. Um caso pode explorar outro ponto livremente, desde que outro demonstre o que ele cita.
- Pelo menos um critério de aceite do chamado precisa ser demonstrado. Citar só uma regra mais fácil não aprova.
- Se falta uma condição, o caso fica sem conclusão, com a frase "Passou, mas nenhum caso verificou o que ... pede" e o que falta.
- Se a tentativa é aprovada e algum critério ficou sem demonstração, o histórico diz qual.
- Nada disso impede uma falha. Um defeito com apoio das regras continua valendo com qualquer citação.
- Os agentes não recebem essa lista. Ela só limita o que um resultado positivo pode afirmar.

## Quando o revisor discorda

- A discordância sobre qualquer caso, do executor (CT) ou do próprio revisor (RV), deixa a revisão como "O revisor discordou". O motivo aparece no histórico e em "O que ficou de fora".
- A tentativa fica sem aprovação. A decisão sobre a Release Note é independente da revisão dos testes.
- Uma falha comprovada, com a qual o revisor concordou, continua como falha mesmo que ele discorde de outro caso.
- Uma falha que só o revisor reproduziu, com apoio das regras, nunca é descartada por opinião. Ela continua como falha e impede a aprovação.
- Se o caso do revisor falhou na comparação sem apoio das regras, ele fica sem conclusão. O texto diz "falhou na comparação, mas ficou sem conclusão" e traz o motivo. Não é defeito nem achado adicional. Mesmo assim, se nenhum caso do executor comprovou uma falha, a revisão fica divergente. A aprovação nunca sai.

## O reteste repete o que o revisor achou

Quando um caso do revisor (RV) comprova uma falha, o reteste repete esse mesmo caso na nova versão. O motor faz isso sozinho, sem depender de o revisor escrever o caso outra vez.

- O caso entra no plano com o próximo número CT livre. O plano diz de onde ele veio, por exemplo "CT-08 repete RV-03 da investigação original".
- A regra, os passos, os valores e a autoria continuam os originais. Os dados da investigação anterior não mudam.
- Se o plano já tem um caso idêntico, nada é duplicado. O caso existente ganha a prioridade.
- Primeiro roda o que falhou, com os achados do revisor. Depois roda o que passou.
- Cada um desses casos roda duas vezes no laboratório e uma vez na revisão.
- O achado só se encerra quando o mesmo teste passa. Um caso novo do revisor com o mesmo número não encerra o anterior.

A repetição é feita pelo motor e não gera outra chamada de IA. O teto de custo aceito não muda, mas a leitura do revisor recebe mais casos e pode custar um pouco mais.

## Limites

Se apenas o revisor encontra uma diferença e nenhum caso do plano comprova uma falha, a investigação fica inconclusiva. O achado fica disponível para análise, sem relato automático ou reteste da versão por esse caminho.

- A repetição do achado comprova só os mesmos passos e valores. Ela não procura variações da falha.
- O executor não interpreta o caso herdado do revisor, porque só lê os casos que escreveu. Quem lê o resultado é o revisor, que também escreveu esse caso.
- Se o teto de custo, o tempo ou uma interrupção encerrar o reteste antes, o achado continua em aberto.
- Um reteste iniciado antes desta mudança mantém o plano já gravado.

- A referência cobre as ações e verificações do Mercado Demo. Outro produto precisa da sua própria referência.
- Demonstrar uma condição não é cobrir todos os valores possíveis. A aprovação vale para o que foi testado.
- Em um chamado com vários critérios, a aprovação pode sair com um deles sem demonstração. O aviso fica no histórico, não no título do resultado.
- O chamado 4524 não pode ser aprovado por agentes reais. O valor do estorno também está na linha da venda, e nenhuma verificação lê só a linha do estorno.
- Repetir o cancelamento em sequência demonstra FIN-018, mas não testa cancelamentos simultâneos.
- O laboratório não descreve o texto exato do histórico. Só "cancelamento", "solicitação de estorno" e o valor estornado têm apoio nas regras.
- A regra das parcelas pede a ordem e a soma, sem dizer qual parcela recebe o centavo restante.
