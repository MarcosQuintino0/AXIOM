# 2026-12-25-afericao-conhecimento · A prova consegue distinguir os métodos?

Segundo ciclo de desenvolvimento pré-V27. Motor de `9be66c2`, mesma
branch. [Piloto anterior](../results/2026-12-25-paridade-conhecimento.md)
e [resultados deste ciclo](../results/2026-12-25-afericao-conhecimento.md). Resumo SHA-256
do protocolo externo registrado antes da execução
`d385c26db2045d882fa0a24846878c247f2f9164cd6edbf1ae898813be8948ed`.

## Pergunta principal

A escolha da ação, as fontes concorrentes e o efeito em unidades
explícitas deixam espaço para distinguir as duas buscas? Para considerar
a prova promissora, exigir controle com até 90% de decisões comprovadas,
pelo menos três famílias em que só um método acertou, nenhuma ambiguidade
material pendente e respeito aos limites. Verificar separadamente
viabilidade do tamanho de uma confirmação, incerteza e isolamento.
Não promover a busca pelo piloto.

## Desenho congelado

- 24 pedidos novos em três produtos fictícios. Mesmo modelo Sonnet 5.6
  medium, dados e instância por par. Oito tipos de tarefa recorrentes,
  com vocabulário, normas e quantidades por produto. Não assumir 24
  observações independentes para extrapolar para a empresa.
- B usa busca textual BM25. D usa o Core. Os dois recebem resposta
  da primeira consulta e permitem nova pesquisa. O agente escolhe
  a operação e a quantidade. O estado distingue pedidos e unidades.
- L e R recebem o mesmo registro de D, sem a resposta. Uma nova
  instância reproduz e confere os efeitos. Ordem igual no par e variável
  entre famílias. Resposta livre em L. R acrescenta orientação curta
  para relacionar condição, regra e efeito. Sem consultas adicionais.
  Esta comparação mede interpretação com pacote fixo. É distinta da
  ativação espontânea de uma skill.
- Alternar a ordem dos métodos e usar contexto novo por tentativa.
  Sem feedback antes do fechamento dos dois pares. Derivar a chave
  em sessões novas após fechar as 96 tentativas. Usar duas leituras
  sem acesso às respostas e arbitrar diferenças. Avaliar separadamente
  a justificativa sem expor o grupo. Uma entrega sem prova não pontua.
- Exigir transação observada na quantidade indicada, veredito correto,
  referências efetivamente entregues que cubram um conjunto suficiente
  e explicação fiel. A insuficiência exige explicar o que falta. Uma
  negativa da aplicação também pode ser uma observação válida. Medir
  recuperação entre decidíveis, alarmes, recusas, consumo e duração.
- Diagnóstico de tamanho para ganho de dez pontos contra zero, margem
  útil de cinco pontos e teto de 240 famílias. Não demonstrar superioridade
  com este estudo. Ver [contratos](../../docs/engenharia/medicao-conhecimento.md).

## Limites

Até 48 horas, duas rodadas de ajustes, 144 sessões de desenvolvimento
incluindo controles, 12 minutos, US$ 1 e 40 mil tokens por operador.
Preparo e avaliação com consumo mensurável até US$ 100 e quatro milhões
de tokens. Interromper por exposição, falta de medição do operador
ou falha sistemática. Manter as falhas no denominador. Sem dados reais
nem reserva com a infraestrutura comum.

## Adendo anterior à segunda rodada

Após encontrar somente decisões que exigiam várias fontes no primeiro
lote decidível, congelamos uma calibração inédita em outro domínio.
Protocolo externo
`576956ddc01345fd3bf20e9edfe22eee56f1c7cd120e7b07f989ffc01af0e449`.
Dez pedidos de uma biblioteca, 16 documentos, 40 sessões adicionais
dentro do mesmo teto. Quatro regras diretas, quatro combinações e duas
lacunas planejadas, com classificação verificada depois do fechamento.
Em B e D manter a pesquisa com os mesmos limites. Em L e R incluir
deliberadamente todo o acervo deste produto pequeno junto à reprodução
dos eventos de D, sem selecionar as respostas. Esse controle isola a
interpretação com toda a prova disponível. Não pontuar como descoberta
de documentos nem misturar o resultado ao primeiro lote. Não fazer
terceira rodada nem promover a busca com base nessa calibração.
