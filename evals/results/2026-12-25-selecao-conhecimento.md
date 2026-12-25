# Seleção de conhecimento na preparação da investigação

[Referência](../baselines/2026-12-25-selecao-conhecimento.md) ·
[Hipóteses e critérios](../experiments/2026-12-25-selecao-conhecimento.md)

## O que foi medido

A busca automática de uma investigação preparada passou pela CLI `product`,
com acervos sincronizados por arquivo, data de 15/12/2026 e permissão
para uma fonte de regras por catálogo. A preparação real não executou
operações. A ponte local entregou ao operador o pedido, o estado público,
o texto das fontes encontradas e IDs opacos estáveis. A busca manual usou
o Core com até cinco resultados. Reabrir só devolvia uma referência já
entregue. O teto de 6.000 caracteres vale para o contexto serializado
de cada pesquisa. Não inclui os diagnósticos nem todo o pedido ao modelo.

O operador Sonnet 5.6 medium tinha até 40 mil tokens, US$ 1 e 12 minutos
por missão, com contexto novo, sem acesso a arquivos, histórico, chaves
ou ferramentas externas. As operações disponíveis eram as da ponte.
Tentativas intercaladas em grupos de até seis, alternando a ordem de
lançamento. Conteúdo sintético criado por autores separados, sem chaves.
Uma transação por tarefa em quatro variantes locais de um simulador.
O operador testa a autorização ou recusa da quantidade pedida. Efeitos
secundários não decidem esse veredito.

Após lacrar, dois corretores resolveram cada tarefa nova e dois avaliaram
as justificativas embaralhadas sem rótulo de versão. Arbitragem em caso
de desacordo. O cálculo verificou operação, quantidade, veredito, fontes
recebidas e citadas, aceitando provas alternativas e lacuna real. Os
totais de defeitos possíveis vêm de nova execução da ação solicitada,
inclusive se o operador a omitiu. Um defeito aqui corresponde a uma
divergência de autorização em um cenário distinto. Vários cenários podem
ter a mesma causa no simulador.

## Triagem da busca

Quantidade de tarefas com todas as fontes decisivas já na entrada.
P1 e P2 eram lotes técnicos, sem operadores, um corretor cada. A e B
foram usados para desenvolvimento da V29 depois das entregas da V28.
Cada lote com agentes tem quatro acervos novos e cinco tarefas por
acervo. Excluir apenas as lacunas do denominador de recuperação.

| Lote | Cinco | Dez por ordem | Cinco e expressões |
| --- | ---: | ---: | ---: |
| P1 | 12/16 | 15/16 | 13/16 |
| P2 | 7/16 | 14/16 | 9/16 |
| A | 6/18 | 6/18 | 8/18 |
| B | 4/18 | 7/18 | 11/18 |

Priorizar definições explícitas não ativou nenhum vínculo em P1 e P2.
A V28 dobrou a quantidade inicial de referências, mantendo o teto.
No lote A, 131 de 225 resultados das pesquisas manuais do controle e
116 de 185 da candidata já tinham sido entregues. Em B, foram 160 de
250 e 165 de 220. Trocar repetidos por inéditos completou apenas uma
prova adicional nos 40 casos usando título e pedido como duas consultas
fixas. Essa sondagem não reproduz as pesquisas que os agentes formularam.

A mesa separou dois problemas. Em A e B juntos, o controle falhou em
cinco execuções e em quatro recuperações, além de uma falha posterior.
A V28 também falhou em cinco execuções. A V29 preservou as primeiras
cinco posições e acrescentou até cinco linhas que compartilham pares
de palavras relevantes na mesma fonte. Cada par conta uma vez por linha,
com peso maior para os menos frequentes. Sem segundo salto ou alteração
na pesquisa livre. Linhas contestadas, de outra origem, fora da vigência
ou com autoridade incerta não participam da expansão. A nova relação
indica semelhança textual. Não estabelece que a linha fundamenta a decisão.
Em P1 e P2 a estratégia simples de dez continuou melhor. Nos lotes A e B
a seleção por expressões trouxe nove provas a mais que cinco e seis a
mais que dez. A vantagem depende do acervo.

## Decisões com agentes

A V28 perdeu um defeito comprovado em B, mesmo tendo encontrado outro
no mesmo lote. Houve duas decisões líquidas a mais em A, concentradas
em um acervo, e uma a menos em B. O custo por decisão subiu em B.
A V28 foi descartada. A V29 combinou a seleção por expressões com a
orientação fixa do protocolo para reservar tempo para a ação autorizada.
A repetição E separa essas mudanças.

| Lote e braço | Prova inicial | Após buscas | Ação | Decisão comprovada | Defeitos comprovados | Buscas extras | US$ por prova |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A controle | 6 | 15 | 17 | 14 | 6/7 | 45 | 0,0786 |
| A V28 | 6 | 16 | 19 | 16 | 7/7 | 37 | 0,0702 |
| B controle | 4 | 16 | 18 | 16 | 3/4 | 50 | 0,0809 |
| B V28 | 7 | 17 | 16 | 15 | 3/4 | 44 | 0,0830 |
| C controle | 4 | 16 | 19 | 16 | 7/8 | 48 | 0,0732 |
| C V29 | 8 | 16 | 20 | 15 | 6/8 | 37 | 0,0838 |
| D controle | 2 | 18 | 18 | 18 | 8/8 | 44 | 0,0610 |
| D V29 | 7 | 17 | 20 | 19 | 8/8 | 27 | 0,0529 |

As duas primeiras colunas de resultado têm denominador 18, as de ação e
decisão têm denominador 20. Dois casos em cada lote tinham informação
insuficiente. Nenhum falso alarme em A a D. Ganhos e perdas de decisões
em pares, respectivamente, foram 3 e 1, 2 e 3, 1 e 2, 2 e 1. A V29
perdeu um defeito em C. Nesse caso faltou recuperar uma fonte necessária.
A outra perda pareada foi por estouro de tokens. Houve ainda um segundo
estouro em tarefa que o controle também não comprovou.
O executor estima a reserva antes da chamada. O consumo efetivo só
chega depois. Os totais de 41.287 e 43.603 excederam o limite por
tentativa e as entregas foram descartadas e contadas como falhas.
Não houve reposição. Os demais 158 operadores de A a D entregaram.

A V29 trouxe nove provas iniciais adicionais em 36 tarefas decidíveis,
mas empatou em 34 decisões comprovadas em 40. Em C, a cobertura inicial
subiu 22,2 pontos e a decisão caiu uma. Em D, subiu 27,8 pontos e a
decisão ganhou uma. Não passou na condição de preservar o desfecho nos
dois lotes. As consultas manuais caíram de 92 para 64. O custo por prova
subiu de US$ 0,0732 para US$ 0,0838 em C e caiu em D.

## Repetição E

Dez tarefas de C, sem novos defeitos contabilizados. Mesma chave após
verificar tarefas e acervos idênticos. Justificativas avaliadas de novo.

| Busca | Orientação | Ação | Prova inicial | Decisão comprovada | Defeitos comprovados | Falsos alarmes | Buscas extras |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cinco | Ausente | 9 | 2 | 6 | 2 | 0 | 21 |
| Cinco | Presente | 10 | 2 | 7 | 2 | 0 | 18 |
| Expressões | Ausente | 9 | 5 | 7 | 2 | 0 | 19 |
| Expressões | Presente | 10 | 5 | 8 | 2 | 1 | 17 |

A combinação gerou um falso alarme na repetição, mesmo tendo as fontes
necessárias disponíveis e citadas. A justificativa foi rejeitada. O controle comprovou
uma decisão a menos que na primeira passagem pelas mesmas tarefas. A
combinação manteve as oito. As duas mudanças isoladas recuperaram tarefas
diferentes. Com dez tarefas, isso não comprova que os efeitos se somam.

## Custos e controle

| Lote | Sessões | Tokens | US$ operadores | Segundos somados | Lacre abreviado |
| --- | ---: | ---: | ---: | ---: | --- |
| A | 40 | 727.701 | 2,2232 | 874 | `6f2ebd8aa8c6` |
| B | 40 | 820.783 | 2,5386 | 950 | `75bb7bec59a8` |
| C | 40 | 797.743 | 2,4281 | 959 | `b1eb39d1b62a` |
| D | 40 | 686.962 | 2,1034 | 803 | `0fa8b612ed11` |
| E | 40 | 705.288 | 2,1406 | 860 | `740b14357da4` |

Total de 200 sessões, 3.738.477 tokens e US$ 11,4339 dos operadores.
Desenvolvimento e mesa com Opus 5.6 medium, 2.107.715 tokens incluindo
cache e US$ 4,4823 separados. Custos informados pela CLI. Sem medição
financeira dos demais revisores ou infraestrutura. Quatro lotes inéditos
de 20 pares, 16 acervos e 674 linhas. Uma arbitragem de chave em A,
duas divergências arbitradas em C. Os lacres vinculam as atribuições e
entregas. Não garantem isolamento administrativo. O comando `--audit`
vetou a projeção de amostra nos quatro lotes. A reserva ficou fechada.

Como diagnóstico adicional em A a D, reconstruir as respostas da ponte
local substituindo apenas trechos já entregues por ID e indicação de
repetição preservou a recuperação integral do texto original em memória.
As respostas das consultas extras ficariam entre 44,1% e 62,2% menores
em bytes, por grupo. Sobre toda a entrada reenviada a cada turno, entre
5,3% e 15,3%. Não é medição de tokens poupados, de comportamento depois
da alteração nem de estouros evitados.

## Reprocessamento dos lacres

O novo modo [`--outcomes`](../../docs/engenharia/medicao-conhecimento.md)
reproduziu as contagens de ação, provas iniciais e finais, decisões
comprovadas, falsos alarmes e defeitos comprovados dos cinco lotes.
Em B detectou o defeito perdido apesar da igualdade dos totais. Em C
sinalizou a perda e as duas tentativas sem resposta. Em E sinalizou o
novo falso alarme. A e D não tiveram esses sinais, o que não basta para
aprovar a versão. A conferência em E mantém os pares do lacre, inclusive
o contraste entre orientação isolada e busca isolada. Não estima efeito
conjunto dos quatro grupos. A implementação do controle posterior à
campanha usou US$ 1,1608 de Opus, contabilizados à parte.

## Decisão

Encerrar a campanha no limite registrado e retirar ambos os protótipos.
A busca inicial mais completa não garantiu uma decisão melhor. O
simulador e os manuais sintéticos avaliam uma parte do trabalho de QA.
A ponte simplificou a apresentação dos documentos e não mede a frequência
de uso real, interfaces de clientes, aprendizado ou desempenho de produção.
A [triagem seguinte](../experiments/2026-12-25-cinco-referencias.md)
investiga se a ordenação cabe nas cinco vagas originais.
