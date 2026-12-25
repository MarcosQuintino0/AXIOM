# Calibração mista do Knowledge Core antes da V27

**Decisão de engenharia** · Usar o lote para estudar a busca e as consultas
adicionais. A pontuação de decisão não está qualificada para aprovar a V27.
A data de referência chegou ao simulador e aos corretores, mas foi omitida
nos 96 textos de entrada dos agentes. Dois pedidos dependiam dessa data.
Outro pedido revelou uma diferença entre avaliar a autorização de uma
operação e detectar um erro no saldo resultante.

[Protocolo e critérios registrados antes da coleta](../experiments/2026-12-25-calibracao-mista-conhecimento.md)
e [piloto anterior](2026-12-25-afericao-conhecimento.md).
Motor preservado em `27a23ee`. Não houve uso da reserva ou de dados de cliente.

## Desenho e execução

Foram 24 pedidos novos, 120 verbetes e 96 entregas sem falha técnica.
Cada produto teve três pedidos de uma fonte, dois de duas, um de três,
um de quatro e uma lacuna. Dois avaliadores independentes por domínio,
sem ver as entregas, concordaram em todas as transações, decisões e
conjuntos mínimos de fontes. A chave foi construída somente após o
fechamento dos dois grupos. Outras duas leituras de cada justificativa
sem grupo nem chave divergiram em dois dos 96 registros. Um terceiro
avaliador resolveu as duas divergências antes do cálculo.

O Claude CLI Opus 5.6 medium coordenou a preparação, o Sonnet 5.6 medium
foi o operador e sessões Astra 6.3 fizeram autoria e revisão separadas.
A administração da infraestrutura é comum. O isolamento local e a
separação temporal não atestam independência administrativa. A concordância
de avaliadores do mesmo modelo também admite erro compartilhado.

Fechamento registrado em SHA-256
`d0f9dd7ff09acd73616793b89c02974bb859bffe55e3c3a8238c81405614b37f`.
O comando `--seal` conferiu 24 pares e 48 recibos em cada comparação.

## Placar original, antes da análise das falhas de medição

| Medida | B · BM25 | D · Core |
| --- | ---: | ---: |
| Operação e quantidade corretas | 23/24 | 24/24 |
| Todas as fontes na entrega inicial | 6/21 | 8/21 |
| Todas as fontes ao fim | 20/21 | 20/21 |
| Veredito igual à chave | 21/24 | 21/24 |
| Decisão comprovada | 19/24 | 20/24 |
| Decisão comprovada onde havia regra suficiente | 17/21 | 17/21 |
| Insuficiência comprovada | 2/3 | 3/3 |
| Violações comprovadas | 9/10 | 9/10 |
| Alarmes em operações classificadas como conformes | 2/11 | 2/11 |
| Recusas indevidas por insuficiência | 0/21 | 0/21 |

Os 21 pedidos com regra suficiente medem recuperação de documentos. Os
três restantes exigem identificar a lacuna e verificar a transação. Os
dois métodos reconheceram as três lacunas. Em uma delas B não realizou
a operação. Essa ausência explica a diferença líquida de uma decisão.
Nos 21 pedidos decidíveis houve uma vitória exclusiva de cada lado.

| Fontes necessárias | Pedidos | B inicial | D inicial | B final | D final | B comprovou | D comprovou |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Uma | 9 | 4 | 5 | 9 | 9 | 8 | 8 |
| Duas | 6 | 2 | 3 | 6 | 6 | 6 | 6 |
| Três | 3 | 0 | 0 | 2 | 3 | 1 | 2 |
| Quatro | 3 | 0 | 0 | 3 | 2 | 2 | 1 |
| Lacuna | 3 | — | — | — | — | 2 | 3 |

Nos seis pedidos de três ou quatro fontes, o Core reuniu tudo em zero na
primeira consulta e em cinco ao fim. Isso descreve a utilidade de pesquisar
novamente neste lote. A diferença em relação a 0/13 no piloto difícil não
mede evolução do motor. Mudaram acervos, tarefas e vocabulário, inclusive
a presença de termos em comum entre uma regra e sua definição.

| Produto sintético | B comprovou | D comprovou | Ambos | Só B | Só D | Nenhum |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Viveiro | 6/8 | 6/8 | 6 | 0 | 0 | 2 |
| Observatórios | 6/8 | 7/8 | 5 | 1 | 2 | 0 |
| Ateliê | 7/8 | 7/8 | 7 | 0 | 0 | 1 |
| Total | 19/24 | 20/24 | 18 | 1 | 2 | 3 |

As três discordâncias se concentram em um produto. Não se pode atribuir
a vantagem líquida à qualidade do motor. No controle de interpretação
com as transações e fontes de D, sem novas consultas, L e R comprovaram
os mesmos 20 pedidos. Ambos acertaram 21 vereditos e comprovaram nove
das dez violações. A orientação direta não demonstrou ganho. A auditoria
vetou usar a comparação L/R para dimensionar uma confirmação por falta
de discordância.

## Por que a pontuação ainda não serve para aprovação

A revisão dos três erros comuns mostrou que B e D tinham recebido e citado
todas as fontes previstas. Dois revisores novos examinaram as explicações
e os documentos sem ver a chave.

- Em dois casos o serviço usou 15/12/2026, enquanto os agentes usaram
  25/12/2026, dia da execução. A data da missão estava na configuração
  interna e não aparecia no texto enviado. As oito respostas desses dois
  casos nos quatro grupos mencionaram o dia 25. A revisão prévia tinha
  presumido incorretamente que a data chegaria ao operador.
- Em outro caso os agentes reconheceram a autorização correta e apontaram
  um erro de saldo após a transação. A rubrica avaliava somente a
  autorização. A instrução sobre efeitos fora do pedido não esclarecia
  suficientemente o que fazer com um defeito dentro do próprio pedido.
  É um achado da simulação. Não é um defeito confirmado em produto real.

Dois avaliadores adicionais, sem as entregas, refizeram as 24 análises
usando o dia 25. Ambos mudaram exatamente os mesmos dois vereditos e
conjuntos de fontes. Mantivemos intactas a chave e a pontuação originais.
A tabela abaixo apenas mede a sensibilidade a retirar os casos afetados.

| Recorte | B | D | Discordâncias | Estimativa conservadora | Auditoria numérica |
| --- | ---: | ---: | ---: | ---: | --- |
| Original | 19/24 | 20/24 | 3 | 214 | Sem veto |
| Sem as duas datas | 19/22 | 20/22 | 3 | 231 | Sem veto |
| Sem as datas e o caso de saldo | 19/21 | 20/21 | 3 | 240 | Sem margem para dez pontos |

O lote original cumpre a faixa de 10 a 20 decisões em B e exatamente
o mínimo de três discordâncias. O dimensionamento pontual foi de 96
famílias e o conservador de 214, abaixo de 240. Falhou o requisito de
não haver ambiguidades materiais. A exclusão posterior dos três erros
comuns deixa apenas 9,52 pontos de melhora possível sobre B. Não usar
esses recortes como novos resultados oficiais ou estimativas de poder
garantido. Os pedidos compartilham estruturas, produtos e modelo.

## Repetição das pesquisas

O serviço devolveu as mesmas respostas nas 48 consultas iniciais, 76
consultas adicionais e 47 operações reproduzidas no motor de origem.
Em um diagnóstico complementar definido antes de abrir o placar, também
repassamos a sequência literal de cada agente ao outro mecanismo. Não
houve pedidos de reabertura de original. A tabela conta pedidos com
prova documental completa em 21 decidíveis.

| Quem formulou as consultas | BM25 inicial | Core inicial | BM25 ao fim | Core ao fim |
| --- | ---: | ---: | ---: | ---: |
| Agente com BM25 | 6 | 8 | 20 | 19 |
| Agente com Core | 6 | 8 | 20 | 20 |

Uma pesquisa posterior pode incorporar termos aprendidos na resposta
anterior. Repassar o texto não mostra como o agente reagiria ao outro
motor. O diagnóstico não deu crédito adicional a nenhuma sessão.

## Custo, duração e controles

| Grupo | Pesquisas extras | Tokens | US$ | P95 do operador em segundos |
| --- | ---: | ---: | ---: | ---: |
| B | 37 | 380.481 | 1,1468 | 32,8 |
| D | 39 | 411.429 | 1,2524 | 30,3 |
| L | — | 112.682 | 0,3847 | 8,6 |
| R | — | 131.517 | 0,4618 | 13,1 |

Em cada braço de busca, 22 dos 24 agentes voltaram a consultar.
As 96 tentativas custaram US$ 3,2457 e 1.036.109 tokens. Quatro
controles abertos consumiram US$ 0,0791 e 29.329 tokens. A orquestração
e a correção posterior com Opus somaram US$ 0,7241 e 114.489 tokens.
Total informado de US$ 4,0488 e 1.179.927 tokens, antes de arredondar
as parcelas. Infraestrutura e Astra sem medição financeira. O custo das sessões do
operador com Core ficou cerca de 9,2% acima
da referência neste lote.
Não extrapolar para custos em produção.

Em cinco dos 219 turnos o consumo excedeu a estimativa daquele turno.
Os máximos individuais foram 32.041 tokens, US$ 0,1016 arredondado para
cima e 34,6 segundos. Nenhuma sessão excedeu o limite individual. O P95
exclui a inicialização do contêiner.

O primeiro agrupamento por produto parou ao procurar o código da missão
no recibo. A cópia de análise passou a lê-lo na chave associada à mesma
tentativa. Nenhuma nova resposta foi solicitada. A revisão conferiu a
diferença de uma linha. Um segundo cálculo direto conferiu as 96
classificações e os totais por grupo, produto e número de fontes.

## Correção posterior no laboratório externo

A entrada do agente e a correção agora usam a mesma data de referência
explícita. A montagem interrompe a tentativa se faltar o cabeçalho ou se
a data for diferente. A retomada também confere o cabeçalho dos registros
anteriores. Um problema de saldo após a operação vai para a
observação e não muda por si só o veredito de autorização. A capacidade
de encontrar esses defeitos merece uma métrica própria.

O controle rejeitou os 96 textos antigos, aceitou as 96 reconstruções e
preservou a igualdade dos 24 pares de interpretação. Passaram 78 testes
no laboratório, incluindo 12 de data e comunicação. A integração usou
o serviço real da simulação e um substituto do modelo para inspecionar
a entrada. Os 46 testes de paridade, fechamento e auditoria do repositório
passaram. Não houve nova rodada com agentes depois da correção. O limite
de 100 sessões de operador foi atingido e o lote já foi examinado.

Guardar somente resumos revisados no Git. O laboratório externo mantém
a ferramenta de preparação e as consultas sintéticas privadas para
repetição. Chaves, entregas individuais e pareceres são descartados.
Manter a reserva fechada e não promover mudanças de busca ou orientação.
