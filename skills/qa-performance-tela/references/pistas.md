# Pistas e armadilhas

Leia depois de medir. Siga a parte do tempo que domina e confirme no código antes de mudar.

| Sinal na medição                       | O que procurar no código                                             | Correção possível                                     | Armadilha                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Maior parte esperando o servidor       | Qual chamada pesa; consultas e tamanho da resposta                   | Tratar na API (qa-performance-api)                    | Mexer no JavaScript não muda o que o usuário sente                                              |
| Fila de chamadas                       | Cada uma usa o resultado da anterior?                                | Pedir juntas só as independentes                      | Dependentes em paralelo quebram; mais chamadas simultâneas pesam na API                         |
| Chamada repetida                       | Dois componentes pedem o mesmo; efeito disparado duas vezes          | Pedir uma vez e compartilhar                          | Guarda sem validade mostra dado velho depois de salvar                                          |
| Uma chamada por item                   | Laço que busca detalhe por linha                                     | Busca em lote já existente na API                     | Sem lote, é mudança de API, com permissão por item                                              |
| Tela travada logo depois da resposta   | Cálculo ou busca dentro do laço de linhas; ordenar e filtrar de novo | Calcular uma vez antes do laço, ou usar um índice     | Ordem, empates, arredondamento e filtro precisam ficar iguais                                   |
| Tela travada ao desenhar muitas linhas | Quantidade de elementos; lista sem limite                            | Desenhar só o visível                                 | Quebra busca do navegador, impressão, leitor de tela e totais                                   |
| Tela travada ao digitar                | Trabalho a cada tecla                                                | Espera curta antes de buscar                          | Atraso pode ser regra; resposta antiga não pode sobrescrever a nova                             |
| Biblioteca pesada ou código sem uso    | Quem importa; uso só em uma aba ou ação                              | Importar só a parte usada ou carregar quando pedir    | A aba passa a esperar e pode falhar sem rede; inclua em `conferir`                              |
| Imagem maior que o espaço              | Origem da imagem e tamanhos gerados                                  | Tamanho certo, formato leve, largura e altura         | Carregar **a imagem principal** sob demanda atrasa a tela                                       |
| Tela pulando                           | Espaço não reservado; aviso inserido depois; fonte                   | Reservar o espaço                                     | Aviso tardio pode ser regra de negócio: não remova nem antecipe                                 |
| Arquivo que segura a primeira pintura  | Estilo ou script no topo que a tela não usa de imediato              | Adiar ou separar                                      | Script adiado muda a ordem de inicialização                                                     |
| Sem compressão ou sem prazo de guarda  | Configuração do servidor de produção                                 | Ligar compressão; guardar arquivo com nome versionado | O servidor local pode não ser o de produção; nunca guarde o HTML de entrada nem dado de usuário |

## Por tecnologia

- **React:** cálculo refeito a cada desenho; chave instável em listas; contexto que redesenha tudo; efeito que dispara a busca duas vezes; rota sem carregamento separado. Memorizar só onde há custo medido.
- **Angular:** função chamada no template; lista sem `trackBy`/`track`; detecção de mudança em toda a árvore; inscrição repetida (`async` várias vezes no mesmo fluxo); módulo que poderia carregar por rota.
- **Vue:** método no template no lugar de `computed`; observador profundo em lista grande; `key` instável; componente global pesado.
- **HTML montado no servidor:** o tempo até o HTML é consulta e montagem no servidor; procure consulta por linha no modelo e paginação feita na memória. Fragmento guardado precisa separar usuário e permissão.
- **Várias páginas com jQuery:** seletor e inserção dentro de laço (monte tudo e insira uma vez); o mesmo evento ligado a cada recarga; chamada síncrona; bibliotecas inteiras em toda página. Adiar script muda a ordem de `ready`.

Sem mapa de código, a pista aponta o arquivo publicado: ache a fonte buscando um texto ou nome no projeto, ou gere o mapa na cópia `original` e meça de novo.

## Antes de mudar, pergunte

- A demora é de propósito (confirmação, limite de tentativas, animação exigida)?
- Quem mais usa esse código?
- Depois de salvar, a tela ainda mostra o dado novo?
- O perfil sem permissão continua sem ver e sem baixar o que não pode?
- O ganho é percebido? Menos de um décimo do tempo não se prova aqui.

Nunca remova validação, permissão ou proteção para ganhar velocidade.

## Casos que enganam

**Fila de chamadas, uma por linha.** A saída é buscar em lote, na tela e no servidor. Disparar tudo em paralelo costuma piorar o servidor para os outros usuários. Quando o paralelismo for uma opção óbvia, diga no chamado por que não foi escolhido, com medida sob carga se a missão tiver k6.

**Lista inteira na tela.** Confira os dois lados: quantas linhas a tela desenha e quantas a API devolve. Se a API manda tudo, desenhar menos só esconde metade do problema. Proponha página no servidor, com total, contagens, filtro e busca calculados lá sobre a lista inteira, e a tela usando esses campos. Só limitar a resposta quebra o total e a busca. Regra que pede total ou busca completa não impede paginar: diz o que o servidor precisa devolver. Teste a correção em cópia e prove com `comparar-conjunto`, em vez de encerrar como decisão de produto.

**Rota nova.** Crie a rota na cópia do servidor e declare a versão. Prove com `comparar-conjunto`, com `--tela-depende-da-api` porque a tela nova não roda no servidor antigo, e use o resultado como a `comparacao` do achado, com `servidor`.

**Tela que pula só em parte das visitas.** Procure o que chega depois e empurra o conteúdo: aviso, imagem sem tamanho, fonte, segunda chamada, bloco que só aparece com a resposta. "Oscilou" não é conclusão: se não achar, diga o que foi procurado.

**Custo a cada digitação ou atualização.** Ao corrigir uma função cara chamada pelo desenho da tela, confira todas as funções chamadas por linha no mesmo trecho, não só a primeira.
