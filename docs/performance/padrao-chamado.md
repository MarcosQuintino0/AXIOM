# Padrão do chamado para o dev

A CLI monta o chamado a partir do `achados.json` e das comparações. O agente escreve o texto e as referências, e os números entram sozinhos. Só uma comparação **comprovada** gera chamado.

## Partes

O chamado é um arquivo Markdown (`chamados/<id>.md`), com os prints na pasta `imagens/` ao lado. Ao abrir o chamado em outra ferramenta, anexe os prints. Ele traz só o que o dev precisa para decidir e agir. O resto fica no painel.

| Parte               | Conteúdo                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| Cabeçalho           | `[Performance]`, o problema em uma frase, API, tela e prioridade sugerida                               |
| Resumo              | O tempo de hoje, o que isso significa, em que tela aparece e os prints da tela e da aba Network         |
| Resultado           | O ganho em uma frase, a tabela de antes e depois e o print do depois                                    |
| Sugestão de solução | Como é hoje, o que muda, o diff testado e como desfazer                                                 |
| Riscos              | Primeiro o que o dev precisa avaliar, depois o que a análise já respondeu, com a prova na própria frase |

Quando um cache do sistema esconde as consultas de uma chamada repetida, a tabela mostra também as da primeira chamada.

Rodadas, consultas uma por uma, máquina, alternativa e limites do teste ficam no painel.

## Regras de escrita

- Escreva para quem não acompanhou o teste. Uma ou duas frases por campo, sem siglas próprias e sem log.
- Linguagem simples. Termo técnico vem com a explicação na mesma frase.
- Nenhuma afirmação sem prova.
- Não digite tempo nem porcentagem medidos no texto. A CLI recusa um número que nenhuma comparação mediu.
- Diga "neste teste". Não prometa o mesmo ganho em produção.
- O dev decide. O chamado sugere.

## Riscos: resposta ou pergunta

Quem analisa tem o código. Por isso, cada risco é uma resposta com prova ou uma pergunta que só o dev responde. Nunca escreva "sem risco".

| Situação                    | Quando usar                                                 | O que escrever                          |
| --------------------------- | ----------------------------------------------------------- | --------------------------------------- |
| `nenhum-impacto-encontrado` | O código ou o teste mostra que nada muda                    | A conclusão, o porquê e a prova         |
| `impacto-confirmado`        | O código ou o teste mostra uma mudança                      | O que muda e a prova                    |
| `possivel-impacto`          | O efeito depende de algo fora do código, como o volume real | A ligação encontrada e uma pergunta     |
| `nao-verificado`            | A resposta está em outro sistema, como o de um parceiro     | O motivo, o que foi lido e uma pergunta |

| Não escreva                                      | Escreva                                                                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| "Memória: não medimos"                           | "Memória: não deve aumentar de forma relevante. Os mesmos itens já eram carregados, com limite de 100 pedidos por página, e não há cache" |
| "Pode afetar o detalhe. Abrir a tela e conferir" | "Detalhe do pedido: não é afetado. Usa outra consulta, que já traz os itens"                                                              |
| "Acompanhar em homologação", "Falta a tela"      | Nada no chamado: é do QA e vai para `nao_verificado`                                                                                      |

## O que sempre verificar

| Pergunta                      | O que procurar                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Quem mais usa este código?    | APIs, telas, tarefas agendadas e relatórios                                    |
| O retorno mudou?              | Campos, ordem, nulos e arredondamento                                          |
| A regra de negócio mudou?     | Estoque, permissão e isolamento entre clientes                                 |
| Os dados podem ficar antigos? | Cache sem atualização                                                          |
| A gravação ficou mais lenta?  | Índice novo em tabela muito gravada                                            |
| O consumo mudou de lugar?     | O que era carregado antes e agora, o limite da página ou do lote e se há cache |
| Como publicar e desfazer?     | Índice criado sem travar a tabela                                              |

Se a mudança trocar `select *` por colunas, procure quem usa cada coluna removida: mapeamentos, telas, relatórios e integrações.
