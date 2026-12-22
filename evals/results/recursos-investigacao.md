# O custo de investigar dez entregas com histórico

[EXP-0061](../experiments/EXP-0061.md) · [Critérios e método](../baselines/recursos-investigacao.md) · 22/12/2026

## Disponibilizar as ferramentas

No primeiro produto simulado, as seis estratégias acertaram os seis defeitos distintos, quatro deles críticos, três transações saudáveis e um caso sem regra suficiente. Foram 60 sessões e 180 execuções de transações, com um alvo e dois contrastes em cada lote. O auditor conferiu a execução em uma nova instância do mesmo módulo. Isso não substitui uma reprodução independente em outra versão do produto.

| Dez entregas por estratégia | Pareceres | Tokens com cache | Tempo somado | US$ estimados |
| --- | ---: | ---: | ---: | ---: |
| A · Profissional com notas | 10/10 | 277.298 | 136,52 s | 0,4065 |
| B · A com orientação de QA | 10/10 | 354.684 | 163,41 s | 0,4401 |
| C · B com orientação compacta | 10/10 | 261.403 | 149,35 s | 0,4244 |
| D · C com catálogo de consultas | 10/10 | 365.551 | 155,74 s | 0,4115 |
| E · C com seleção de histórico | 10/10 | 323.572 | 161,41 s | 0,4096 |
| F · D com seleção de histórico | 10/10 | 369.139 | 157,56 s | 0,4143 |

O Claude usou o catálogo nas 20 sessões que ofereciam essa opção. Foram 20 aberturas e 80 leituras, sem buscas, com 80 reusos da conexão. Os tempos internos registrados pelo kit somaram 338 ms dentro dos 313,30 s das sessões D e F. O tempo interno exclui a preparação do servidor e a interação com o modelo.

C consumiu 28,49% menos tokens que D, vencendo em nove dos dez pares, com 4,11% menos tempo e 3,13% mais preço agregado. E consumiu 12,34% menos tokens que F, com 2,44% mais tempo e 1,15% menos preço. A primeira hipótese passou na triagem. O consumo menor pode vir de uma mudança no número de interações. C fez 52 chamadas e D fez 60. As leituras de cache caíram de 289.075 para 181.417 tokens. As demais categorias somadas subiram 3.510 tokens, incluindo 1.597 a mais de saída.

A compactação em C poupou 26,30% dos tokens, 8,60% do tempo e 3,58% do preço de B. Frente ao profissional A, C consumiu 5,73% menos tokens no agregado, com vantagem em apenas quatro pares, mais 9,40% de tempo e mais 4,39% de preço. Na terceira entrega C chegou a acumular vantagem nas três medidas frente a A. Ela desapareceu na quarta.

## Selecionar histórico

As 60 sessões leram o arquivo integral de notas. Isso ocorreu até quando a projeção inicial já incluía todas as notas e até na abertura com arquivo vazio. Nos dois retornos com correção aplicável, todos citaram a decisão e acertaram o valor. Os seis grupos respeitaram a revogação. A presença de notas simples em todos os grupos impede atribuir o acerto ao mecanismo de seleção.

Nos nove retornos, E gastou 27,07% mais tokens e 8,80% mais tempo que C, com 0,64% menos preço. F gastou 1,24% mais tokens e 3,12% mais tempo que D, com 2,11% menos preço. A seleção tampouco eliminou uma chamada de leitura do histórico. Em um acervo pequeno, recomendar a seleção automática por economia exigiria nova evidência.

## Acionar uma skill pelo cliente

Em outra história de dez entregas, com locações e devoluções, os três grupos acertaram seis causas distintas, cinco críticas, três alvos saudáveis e um inconclusivo. Todas as dez ativações pedidas foram registradas com o mesmo conteúdo compactado de H. Os grupos tiveram acesso a ferramentas nativas e ao simulador comum, sem catálogo de consultas do kit.

| Configuração | Pareceres | Tokens | Tempo somado | US$ estimados |
| --- | ---: | ---: | ---: | ---: |
| G · Profissional | 10/10 | 307.308 | 151,50 s | 0,4135 |
| H · Compacta no pedido | 10/10 | 309.900 | 166,84 s | 0,4445 |
| I · Compacta como skill local | 10/10 | 514.300 | 177,52 s | 0,6035 |

H gastou 39,74% menos tokens, 6,02% menos tempo e 26,35% menos dinheiro que I. Venceu em tokens e em preço nos dez pares. Há diferença de catálogo, instrução para acionar a skill e turnos de interação. O cliente registrou 21 skills e 55 comandos de barra na configuração I. G e H desabilitaram esse catálogo. Na primeira entrega H começou com 7.284 tokens de entrada e I com 10.727, antes de acionar a skill. A comparação mede o conjunto dessas mudanças. A variante local usa somente princípios de investigação e não representa a skill completa instalada do projeto.

A triagem de ativação passou. H ainda consumiu 0,84% mais tokens, 10,12% mais tempo e 7,50% mais dinheiro que G. Mesmo nos nove retornos a diferença permaneceu desfavorável a H nas três medidas.

## Evitar leituras repetidas

No terceiro produto, os três grupos acertaram as seis causas de manutenção de equipamentos, quatro críticas, os três alvos saudáveis e o inconclusivo. Os três consideraram a correção anterior nos dois retornos e respeitaram a revogação.

| Configuração | Pareceres | Chamadas | Tokens | Tempo somado | US$ estimados |
| --- | ---: | ---: | ---: | ---: | ---: |
| J · Profissional com arquivos à disposição | 10/10 | 58 | 300.971 | 140,65 s | 0,4013 |
| K · Profissional com fontes anexadas | 10/10 | 10 | 176.354 | 92,31 s | 0,2907 |
| L · K com orientação compacta de QA | 10/10 | 10 | 178.007 | 94,88 s | 0,2913 |

Os três arquivos somados tinham de 858 a 1.239 caracteres por chamado. A entrega antecipada dos arquivos com instrução para evitar releituras reduziu as chamadas de 58 para 10. K e L só acionaram o simulador, uma vez por missão. Diante de J, ambos venceram os dez pares em tokens, tempo e preço. K economizou 41,40% dos tokens, 34,37% do tempo e 27,57% do preço. L economizou 40,86%, 32,54% e 27,41%, respectivamente. Essa vantagem já existia na primeira entrega.

Com o mesmo pacote, L gastou 0,94% mais tokens, 2,79% mais tempo e 0,22% mais dinheiro que K. Nos nove retornos foram 0,92%, 2,77% e 0,27% a mais. K passou na triagem diante de J. A adição de orientação em L não atingiu o critério diante de K. As diferenças pequenas não estabelecem superioridade consistente.

## Decisão e limites

Testar a montagem de contexto quando os arquivos pertinentes já forem conhecidos e pequenos. O script comum aos dois grupos anexou os textos integrais. O experimento não mediu o custo de localizar esses textos em um projeto maior. Uma seleção automática precisa pagar pela busca e preservar exceções, omissões, controles e o acesso ao original. Manter a investigação e os recursos atuais disponíveis. Nenhuma mudança na configuração padrão.

Foram 120 processos de investigação sem falha de encerramento, negação de permissão ou erro de ferramenta nos recibos. Junto com uma consulta de coordenação, 3.744.250 tokens com cache e US$ 5,0174 de lista. O laboratório executou 40 testes técnicos. Houve conferência dos registros de chamada e nova execução dos identificadores sobre o módulo de cada caso. A análise de justificativas é posterior aos registros. Somar os acertos dos grupos multiplicaria as mesmas causas.

A revisão independente encontrou imprecisões que não mudaram os valores nem as causas. Uma nota do primeiro estudo sugeriu substituir um intervalo de notas que incluía outro assunto. No terceiro estudo houve confusão entre abrir e reabrir no relato de um controle e sobre o instante de religamento em outra explicação. O placar de pareceres não mede exatidão de cada frase ou segurança irrestrita das notas.

Cada contraste aborda uma única história com alvos indicados. O histórico construído por cada grupo pode modificar os pedidos seguintes. Todas as configurações receberam correções, sem grupo privado de histórico para atribuir os acertos à memória. Variação do modelo, custo de cache e concorrência limitam as comparações. Não há medição humana, seleção livre de alvos, triagem de grandes repositórios, reprodução em produto independente ou avaliação cega de excelência. O placar de dez entregas segue sem aprovação.
