# Padrão do chamado para o dev

A CLI monta o chamado a partir do `achados.json` e das comparações. O agente escreve o texto e as referências, e os números entram sozinhos. Só uma comparação **comprovada** gera chamado.

## Partes

O chamado sai em PDF, HTML e Markdown, com o mesmo conteúdo.

| Parte | Conteúdo |
| --- | --- |
| Título e cabeçalho | `[Performance]`, problema em uma frase, API, tela e prioridade sugerida |
| Resumo | O tempo de hoje, o que isso significa, em que tela aparece e os prints da tela e da aba Network |
| Resultado | O ganho em uma frase, a tabela de antes e depois e os prints das duas versões |
| Sugestão de solução | Como funciona hoje, o que muda, por que fica mais rápido, o que fazer, o diff testado e a alternativa |
| Riscos | O que pode ser afetado, o que foi verificado, a prova e a avaliação do dev, que começa pendente |
| Como conferir | Passos para reproduzir, critérios de aceite e como desfazer |
| Provas | Numeradas e com nome claro: teste de carga, respostas comparadas, consultas ao banco, código e testes |
| Sobre o teste | O que não foi verificado, carga, massa e máquina |

## Regras de escrita

- Escreva para quem não acompanhou o teste. Frases curtas, sem siglas próprias, sem log cru: um log vira tabela ou linha final, com o caminho do arquivo.
- Linguagem simples. Termo técnico vem com a explicação na mesma frase.
- Nenhuma afirmação sem prova. Cada uma aponta para uma evidência.
- Sem prova, a frase sai ou vai para "O que não foi verificado".
- Não digite tempo nem porcentagem medidos no texto. A CLI recusa um número que nenhuma comparação mediu. Metas em critérios de aceite, como "pelo menos 10%", são permitidas.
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
