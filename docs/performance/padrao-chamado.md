# Padrão do chamado para o dev

A CLI monta o chamado a partir do `achados.json` e das comparações. O agente escreve o texto e as referências, e os números entram sozinhos. Só uma comparação **comprovada** gera chamado.

## Partes

| Parte | Conteúdo |
| --- | --- |
| Título e cabeçalho | `[Performance]`, problema em uma frase, API, versão e prioridade sugerida |
| Resumo | A API está em qual p99, o que isso significa e por quê |
| Resultado | Antes e depois, com a diferença |
| Evidências | Índice numerado, gráfico, prints e logs do k6 de antes e depois |
| Sugestão de solução | A menor mudança que resolve, o diff testado e a alternativa avaliada |
| Riscos | Situação, prova e avaliação do dev, que começa pendente |
| O que não foi verificado | Limites claros |
| Como reproduzir, critérios de aceite e como desfazer | Passos e caixas de conferência |
| Condições do teste | Carga, massa, ambiente, pares e consultas em cada chamada |
| Detalhes das evidências | Consultas ao banco, respostas comparadas, código, buscas e testes |

## Regras de escrita

- Linguagem simples. Termo técnico vem com a explicação na mesma frase.
- Nenhuma afirmação sem prova. Cada uma aponta para uma evidência.
- Sem prova, a frase sai ou vai para "O que não foi verificado".
- Não digite tempo nem porcentagem medidos no texto. A CLI recusa um número que nenhuma comparação mediu. Metas em critérios de aceite, como "pelo menos 20%", são permitidas.
- Diga "neste teste". Não prometa o mesmo ganho em produção.
- O dev decide. O chamado sugere.

## Riscos: as quatro situações

Nunca escreva "sem risco". Só é possível dizer o que foi verificado e o que se encontrou.

| Situação | Quando usar | Prova |
| --- | --- | --- |
| `impacto-confirmado` | O teste mostrou uma mudança | Resultado de antes e depois |
| `possivel-impacto` | O código mostra uma ligação, sem teste do efeito | Arquivo e linha |
| `nenhum-impacto-encontrado` | O ponto foi verificado e continuou igual | O que foi buscado ou testado |
| `nao-verificado` | Faltou acesso | Motivo e quem pode verificar |

## O que sempre verificar

| Pergunta | O que procurar |
| --- | --- |
| Quem mais usa este código? | APIs, telas, tarefas agendadas e relatórios |
| O retorno mudou? | Campos, ordem, nulos e arredondamento |
| A regra de negócio mudou? | Estoque, permissão e isolamento entre clientes |
| Os dados podem ficar antigos? | Cache sem atualização |
| A gravação ficou mais lenta? | Índice novo em tabela muito gravada |
| O consumo mudou de lugar? | Menos banco, mas mais memória |
| Como publicar e desfazer? | Índice criado sem travar a tabela |

Se a mudança trocar `select *` por colunas, procure quem usa cada coluna removida: mapeamentos, telas, relatórios e integrações.
