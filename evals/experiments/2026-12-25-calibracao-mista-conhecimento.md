# 2026-12-25-calibracao-mista-conhecimento · Dificuldades diferentes no mesmo acervo

A [aferição anterior](../results/2026-12-25-afericao-conhecimento.md) encontrou
7/24 decisões comprovadas com a busca de referência em acervos maiores
e 10/10 em um acervo pequeno. Ao trocar de produto mudaram ao mesmo tempo
as regras, o tamanho do acervo e o número de fontes necessárias.

## Hipótese e critérios anteriores à coleta

Um lote misto permite observar acertos e falhas dentro de cada produto e
distinguir os métodos. Avaliar uma vez, sem ajustar a dificuldade a partir
do placar. A unidade é o pedido. As oito estruturas de tarefa se repetem
em três domínios. As 96 sessões não são 96 observações independentes.

- Exigir 96 recibos íntegros, configuração e restrições locais conferidas,
  nenhuma ambiguidade material pendente e respeito ao orçamento.
- Exigir os cinco níveis em cada acervo. A classificação final usa o
  menor conjunto de fontes suficiente na correção independente.
- Exigir de 10 a 20 decisões comprovadas em 24 pela referência textual,
  inclusive, e pelo menos três pedidos nos quais apenas um dos dois
  métodos comprovou a decisão. A faixa mede a dificuldade do exercício.
- Separadamente, rodar a [auditoria de tamanho](../../docs/engenharia/medicao-conhecimento.md)
  para um ganho planejado de dez pontos percentuais, margem útil de
  cinco pontos e máximo de 240 famílias. Não alterar esses limites para
  acomodar os resultados. A confirmação exige outra administração de
  infraestrutura e dados inéditos.

## Desenho

Referência `27a23ee`, com o mesmo motor da etapa anterior. Três produtos
sintéticos novos, cada um com 40 verbetes, oito pedidos e um aplicativo
de transações por quantidade. Em cada produto o plano prevê três
pedidos de uma fonte, dois de duas fontes, um de três, um de quatro e
um com lacuna. A distribuição por tipo de operação varia entre os
produtos. Há termos de negócio em comum entre regra e definição. O
pedido não fornece termos de pesquisa, IDs nem número de fontes.

O Claude CLI Opus 5.6 medium coordenou a divisão do trabalho. Autores
distintos prepararam documentos e pedidos. Um revisor independente
avaliou os acervos antes da fixação e os pedidos antes do sorteio.
O agente avaliado usa Sonnet 5.6 medium, sem ferramentas gerais, com
contexto novo. A primeira consulta recebe o pedido integral. A busca
textual BM25 (B) e a híbrida do Core (D) permitem pesquisar novamente,
com até cinco resultados e 6.000 caracteres por consulta e 24.000
caracteres de saldo. A variante da aplicação e o estado inicial são
iguais no par. A ordem dos métodos alterna entre pedidos.

Outras duas sessões por pedido recebem os eventos reproduzidos e as mesmas
fontes de D, sem a conclusão nem novas consultas. L responde livremente
e R recebe uma orientação curta sobre como relacionar regras e efeitos.
Isso mede interpretação com contexto fixo. Não mede ativação de skill.

## Correção e limites

Fixar acervos, pedidos, distribuição, rubrica, programas e configurações.
Conferir os recibos com `--seal` antes de criar a chave. Dois avaliadores
por domínio, sem as respostas, reproduzem a transação em estado restaurado
e determinam fontes suficientes, inclusive rotas alternativas. Arbitrar
divergências antes de cruzar com as entregas. Outras duas leituras de
cada explicação recebem as citações entregues sem grupo nem chave.

Exigir ação e quantidade pedidas, veredito correto, fontes recebidas e
citadas que sustentem a decisão e justificativa fiel. Lacunas exigem
ação e explicação específica. Excluir lacunas apenas do denominador
de recuperação de fontes. Medir também alarmes, recusas, consultas,
consumo, duração e repetibilidade das consultas voluntárias. Preservar
falhas no denominador, sem retentativa.

Limites de 48 horas, 96 tentativas e até quatro controles de operador.
Até 40 mil tokens, US$ 1 e 12 minutos por tentativa. Até quatro milhões
de tokens medidos e US$ 100 incluindo preparo Claude. Interromper por
exposição, ausência de medição do operador, violação dos controles ou
terceira falha externa. Custos de infraestrutura e Astra sem medição.

SHA-256 do protocolo externo
`3eb4b828e9b07bb9273ae25f5f91fda995d1daf28b5ab92cb8c83ff9f4f16a67`.
SHA-256 do manifesto fixado antes da coleta
`5352d14c4d66dd92aa3634c471670322802843fb31e6447636257fcf7e5ae6b2`.

[Resultados agregados e limites da interpretação](../results/2026-12-25-calibracao-mista-conhecimento.md).
