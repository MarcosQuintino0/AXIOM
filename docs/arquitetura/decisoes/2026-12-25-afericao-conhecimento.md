# 2026-12-25-afericao-conhecimento · Conferir as entregas antes de corrigir

Estado · Aceita · 2026-12-25

## Contexto

No [primeiro piloto](../../../evals/results/2026-12-25-paridade-conhecimento.md)
o grupo de referência acertou 29 de 30 decisões. A amostra não comportava
ganho de cinco pontos. O executor administrava a infraestrutura do
corretor. Mudar a pasta da chave não resolveria a permissão comum.

## Decisão

Separar dois controles de engenharia no comando do benchmark. O modo
`--seal` verifica se cada tentativa prevista tem um recibo no cenário
pareado, mesmo em falha. O modo `--audit` recebe apenas contagens da
correção por família. Indica limitações de teto, discordância e tamanho.
Nenhum dos dois abre missões, cria chaves ou aprova uma candidata.

Em desenvolvimento local, é possível derivar uma chave após fechar o
lote. Fixar previamente o acervo, a aplicação, a seleção, as instruções
e os critérios. Depois do fechamento, dois corretores novos recebem
os enunciados e o ambiente restaurado sem as entregas. Resolver
divergências e fixar a chave antes de juntar as respostas. Manter os
pacotes individuais fora do repositório. Uma confirmação continua a
exigir administração separada do executor e do corretor.

## Consequências

A equipe pode identificar lotes incompletos e hipóteses que não cabem na
amostra sem repassar as respostas aos operadores. Uma soma de verificação
não certifica a autoria do recibo, a hora de criação ou o isolamento.
Os dois lados precisam de execução realmente independente. Cenários
comparáveis e ausência de pistas exigem revisão externa ao comando.
Ver [contratos](../../engenharia/medicao-conhecimento.md).
