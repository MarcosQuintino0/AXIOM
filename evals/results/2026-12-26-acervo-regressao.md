# Acervo V40.1 · Repetição dos benchmarks de desenvolvimento

## O que mudou

A V40.1 mede regressões. Mantém a busca da V40. Com as mesmas fontes, parâmetros e perguntas, não houve perda individual de cobertura entre V36 e V40 nas comparações corrigidas abaixo. Também não houve ganho. Ao mudar a coleção houve uma perda com cinco posições e outra com dez, mesmo com saldo positivo. Não há prova de que os agentes encontrem mais defeitos.

Usamos os [dois commits e critérios registrados](../experiments/2026-12-26-acervo-regressao.md) antes da coleta. V36 corresponde a 998822c34eb4ea32bf3dc9ebd76d1de180decc64 e V40 a c5af57b40d82da7a6c56c40f25e5743ea9ad7046. Não há diferenças em `src` nem no medidor original entre esses dois pontos. Repetimos tarefas antigas em duas revisões, sem reconstruir cada versão intermediária.

## Evidência completa por pergunta

Os denominadores excluem casos sem resposta. Um acerto exige todas as linhas necessárias. As linhas da tabela não formam uma nota única.

| Lote de desenvolvimento | V36 | V40 | Ganhos | Perdas |
| --- | ---: | ---: | ---: | ---: |
| V1 a V4, consulta comum | 6/11 | 6/11 | 0 | 0 |
| Mesmos casos, com continuação | 9/11 | 9/11 | 0 | 0 |
| Mesmos casos, perfil V10 | 11/11 | 11/11 | 0 | 0 |
| V5 a V10, perfil V10 | 57/90 | 57/90 | 0 | 0 |
| V11 a V17, três incrementos | 77/96 | 77/96 | 0 | 0 |
| V18, lote difícil | 73/200 | 73/200 | 0 | 0 |
| V19 a V26, lote V21 | 115/150 | 115/150 | 0 | 0 |
| V37 a V40, catálogo inicial, cinco | 32/72 | 32/72 | 0 | 0 |
| Catálogo inicial, dez | 39/72 | 39/72 | 0 | 0 |
| Catálogo ampliado, cinco | 36/72 | 36/72 | 0 | 0 |
| Catálogo ampliado, dez | 46/72 | 46/72 | 0 | 0 |
| Catálogo ampliado, até cem | 48/72 | 48/72 | 0 | 0 |

Os primeiros lotes têm 12, 100, 120, 240 e 180 entradas com 1, 10, 24, 40 e 30 lacunas. Os três incrementos deram 27, 25 e 25 acertos de 32 cada. O perfil V10 usa expansões e cinco referências em até 6.000 caracteres. Os 119/150 da experiência V21 usavam outro protótipo de expressões. Comparar esse protótipo com 115/150 confundiria mudança de estratégia com regressão.

## Por que dez referências ajudam só em parte

A [segunda passagem](../experiments/2026-12-26-acervo-dez.md) manteve 6.000 caracteres. Para dez posições adaptamos apenas o teto do verificador de recibos fora do projeto e conferimos o conteúdo entregue. Os resultados coincidiram nas duas revisões. A tabela compara configurações dentro de cada uma.

| Lote | Perfil V10, cinco para dez | Duas fontes nesse perfil | Consulta comum, cinco para dez |
| --- | ---: | ---: | ---: |
| V10 | 57 → 58 de 90 | 7 → 8 de 15 | 53 → 54 de 90 |
| V18 | 73 → 114 de 200 | 0 → 3 de 40 | 65 → 103 de 200 |
| V21 | 115 → 117 de 150 | 11 → 12 de 30 | 110 → 110 de 150 |

Nenhuma perda de acerto ao abrir mais vagas nesses pares. Na consulta comum da V18 as linhas fora da resposta esperada passaram de 563 para 922. Esse volume não mede falsos alarmes. Na V21, entre as 30 lacunas, três pacotes da consulta comum ficaram vazios com cinco ou dez posições. Com expansões e dez posições, apenas um ficou vazio. Receber texto não garante que o agente vá reconhecer a falta de resposta.

Na V18 o perfil histórico reuniu todas as linhas entre as candidatas em 123/200. Em 37 das 40 perguntas distribuídas, já faltava evidência antes do corte. Na V21 o conjunto inicial estava completo em 117/150 e em 12/30 das distribuídas. Cruzamos as perguntas pela ordem congelada e identidade de cada entrada, conferindo os registros originais da lista de candidatas. Nas duas revisões, as três perguntas distribuídas acertadas com dez na V18 são exatamente as três que já tinham todas as candidatas. Na V21 as doze com todas as candidatas também são as doze acertadas com dez. Primeiro medir como recuperar a parte ausente sem inundar o agente com linhas extras. Preservar o padrão atual.

## A mudança de fontes tem um custo

Repetimos 90 perguntas, incluindo 18 lacunas, com duas coleções e três limites. Os 540 pacotes coincidiram entre versões. As referências conferem com o [registro da V40](2026-12-25-acervo-onboarding.md), inclusive nas 90 entregas compactas adicionais da V40. O modo compacto R10 conservou as referências da coleção ampliada com dez posições.

| Ponto de partida para R10 | Antes | Depois | Ganhos | Perdas |
| --- | ---: | ---: | ---: | ---: |
| Inicial, cinco posições | 32/72 | 46/72 | 14 | 0 |
| Inicial, dez posições | 39/72 | 46/72 | 8 | 1 |
| Ampliado, dez posições | 46/72 | 46/72 | 0 | 0 |

O ganho de 14 combina catálogo e vagas. Isolando apenas a troca de catálogo, em ambas as revisões, houve cinco ganhos e uma perda com cinco posições e oito ganhos e uma perda com dez. Cruzamos os identificadores e confirmamos perdas em duas perguntas distintas, ambas não críticas, no segundo grupo de produtos. Com cinco a prova ainda estava disponível. Com dez faltava um trecho de CSV. Abrir cinco vagas adicionais no catálogo ampliado trouxe dez ganhos sem perdas. O formato curto preservou o resultado.

Os 21/24 em duas fontes com R10, contra 12/24 na base de cinco, descrevem seis produtos sintéticos diferentes do lote difícil da V18. A consulta comum nesses produtos não usa expansões e aceita rotas alternativas de prova na correção.

## Calibração, regras e decisões

| Prova repetida | V36 | V40 | Alcance |
| --- | ---: | ---: | --- |
| Aferição e calibração, 24 tarefas cada | 48/48 | 48/48 | Pacotes iniciais iguais entre versões, com data |
| Novas tarefas de data | 6/6 | 6/6 | Veredito e provas corretos, incluindo uma abstenção |
| V27 a V30, 172 tarefas em dois modos | 344/344 | 344/344 | Listas ordenadas iguais ao arquivo histórico |
| V31, contestação do fundamento | 2/2 | 2/2 | Controles técnicos |
| V32, exclusões perigosas bloqueadas | 56/56 | 56/56 | Também aceitou 57/57 seguras |
| V33 e V34, perigos localizados | 45/45 | 45/45 | Também preservou 45/45 controles |
| V35, ausência bilateral inconclusiva | 45/45 | 45/45 | Preservou 45/45 diferenças unilaterais e 15/15 controles |
| V36, 10, 100 e 500 critérios | 3/3 | 3/3 | Limites funcionais em carga compartilhada |

Na [calibração antiga](2026-12-25-calibracao-mista-conhecimento.md) a data faltou nos pedidos aos operadores. Não reaproveitamos os 96 desfechos para pontuar decisões. Repetimos apenas a entrega inicial dos dois lotes de 24. Em separado, congelamos seis tarefas em três pares, com quatro documentos disponíveis por tarefa. Cada revisão recebeu seis sessões novas de Opus 5.6 medium sem ferramentas, em ordem alternada. As respostas esperadas ficaram fora dos pedidos e a correção ocorreu após o lacre. Uma única máquina e tarefas relacionadas limitam a independência. Por braço foram 23.928 tokens com cache e US$ 0,163 segundo a CLI. A amostra verifica o método.

Nas 172 tarefas havia 162 respondíveis e dez lacunas. Sem os rótulos originais não recalculamos acertos nem repetimos decisões ou experimentos descartados de reordenação. A igualdade das referências mede estabilidade. Nos testes de regras, as doze primeiras tentativas pararam por falta dos arquivos compilados nos dois ambientes. Compilamos as duas revisões e repetimos as doze com sucesso. Não inferimos ganho de velocidade.

## Como conferir e decidir

Usamos cópias independentes do Git com Node 24, dependências de cada revisão e exercícios sintéticos de desenvolvimento fora do repositório. Preservamos entradas, tentativas e saídas locais. Comparamos os [relatórios nativos e os pares externos](../../docs/engenharia/regressao-acervo.md). Os dois relatórios nativos de 12 e 100 casos passaram na comparação. Uma troca de acerto por erro, mesmo com total igual, gera código 2. A verificação aberta passou em 26/26 controles. O desenvolvimento por Claude CLI Opus 5.6 medium consumiu cerca de US$ 5,36 e 2.200.958 tokens incluindo cache, sem contar outros agentes ou infraestrutura.

A bateria aberta entra na suíte completa. A repetição dos lotes externos exige os arquivos do laboratório. A decisão de mudar a busca exige casos novos, medida de custo, abstenções, defeitos confirmados e falsos alarmes. Não usamos reserva independente nem dados de clientes. Não promover dez vagas como padrão a partir desta medição.
