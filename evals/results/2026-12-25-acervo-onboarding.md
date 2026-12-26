# Acervo · primeira preparação e leitura, V37 a V40

## Decisão

Oferecer preparação paralela para uma coleção nova e leitura opcional com dez vagas. Preservar a consulta habitual e a ordem atual. Retirar os dois experimentos de reordenação. A leitura compacta conservou a lista de referências nas 90 consultas. Esta é uma observação sobre entrega de provas em produtos sintéticos. Não mede decisões de agentes, defeitos nem ganho geral em produtos reais.

## Método

[Plano V37](../experiments/2026-12-25-acervo-onboarding.md) e [leituras adicionais V40](../experiments/2026-12-25-acervo-onboarding-leituras.md). Referência V36 em `998822c34eb4ea32bf3dc9ebd76d1de180decc64`. V37 congela o ponto de partida, V38 inventaria, V39 prepara arquivos inteiros e V40 avalia a leitura. As linhas abaixo isolam componentes. Não são quatro lançamentos.

Autores diferentes produziram fontes e chaves. Quatro produtos de desenvolvimento e dois reservados para transferência, cada um com 12 perguntas respondíveis no material integral e três lacunas. Por produto, quatro provas de uma fonte, quatro de duas, duas de três e duas de quatro. Fonte é arquivo. Sucesso exige que uma rota suficiente de linhas exatas esteja inteira na entrega. Repetições não aumentam a amostra. A transferência só foi pontuada depois da escolha e não orientou ajustes.

Windows, Node 24, fila de laboratório leve. Preparar catálogo assistido por script com IDs estáveis por caminho. Em paralelo, usar [prévia, cópia e sincronização](../../docs/engenharia/acervo.md) e conferir bytes, tipos e linhas. Enviar a mesma pergunta a `taskContext` para investigate, sem expansões, com 6.000 caracteres de contexto. Comparar cinco, dez e até cem vagas. Na leitura curta contar o JSON inteiro sem quebra final, verificar origem, linha, tipo, texto, impressão e versão. Lacrar entregas antes de comparar com chaves em processo separado. Material, chaves e executores locais fora do Git. Administração comum, sem isolamento confirmatório. A atribuição das fontes à base inicial e à extensão foi definida antes da execução.

| Condição | Desenvolvimento | Transferência | Caracteres nas positivas, por lote | Linhas fora das rotas nas positivas |
| --- | ---: | ---: | ---: | ---: |
| A5 · base assistida | 21/48 | 11/24 | 105.600 e 50.592 | 182 e 87 |
| A10 · só mais vagas | 26/48 | 13/24 | 192.838 e 92.493 | 383 e 189 |
| A100 · teto da base | 27/48 | 14/24 | 245.097 e 119.123 | 510 e 256 |
| E5 · coleta ampliada | 24/48 | 12/24 | 105.845 e 51.332 | 175 e 83 |
| E10 · coleta e dez vagas | 31/48 | 15/24 | 198.982 e 96.308 | 388 e 192 |
| E100 · até cem vagas | 32/48 | 16/24 | 257.290 e 126.517 | 532 e 269 |
| R10 · dez em formato curto | 31/48 | 15/24 | 130.034 e 59.765 | 388 e 192 |

## O que mudou

- V38 e V39. De 45 arquivos e 331 linhas para 61 e 420, com prova disponível para 37 e 48 perguntas. Oito visões automáticas idênticas às assistidas com as mesmas entradas. Na transferência, de 20 arquivos e 149 linhas para 26 e 183, com prova disponível para 18 e 22 perguntas. Um CSV de oito linhas entre os 27 arquivos ampliados ficou fora. A referência assistida classificava a extensão como código. A checagem de paridade detectou a diferença antes da pontuação. Uma tentativa de conferir a omissão leu o campo errado do resumo. Corrigida a conferência, a referência manteve o CSV e todos os registros restantes coincidiram. Nenhum arquivo, pergunta ou chave foi removido para compensar a perda.
- E5 sobre A5 ganhou três e perdeu zero no desenvolvimento, ganhou duas e perdeu uma na transferência. Essa perda ainda tinha prova disponível. E10 sobre A10 ganhou cinco e perdeu zero, depois ganhou três e perdeu uma que dependia do CSV. Nenhuma dessas perdas era crítica. A ampliação isolada não atingiu o mínimo de três ganhos líquidos em 24. Evitar substituição automática.
- E10 sobre E5 ganhou sete e três, sem perdas e preservando o início em todas as consultas. Sobre A5, ganhou dez e quatro sem perdas. Por produto, de 3, 5, 8 e 5 para 7, 6, 11 e 7, depois de 5 e 6 para 8 e 7. Por número de fontes, de 12, 6, 3 e 0 para 14, 13, 3 e 1, depois de 5, 6, 0 e 0 para 5, 8, 1 e 1. E100 acrescentou uma prova em cada lote e mais 221 linhas fora das rotas ao todo.
- R10 reduziu os caracteres das positivas frente ao contexto E10 em 34,65% e 37,94%. A comparação contabiliza o contexto útil comum, sem a cópia duplicada do transporte tradicional. Sobre A5 ainda há mais texto e mais linhas fora das rotas. O leitor se restringe a coleções simples. Não substitui diagnósticos completos. R100 fez 35/48, três acima de E100, abaixo dos cinco ganhos exigidos. Só a economia passou para o formato curto.
- B5, ordenação experimental, fez 23/48, seis ganhos e quatro perdas contra A5, uma crítica. Em fontes ampliadas fez 26/48, sete ganhos e cinco perdas contra E5, uma crítica. Preservar as cinco primeiras e variar o restante por arquivo fez 30/48. A cauda reordenada fez 35/48 mas perdeu uma crítica frente a E100. Protótipos descartados.

## Custos e limites

As 18 lacunas receberam trechos. Afirmações indevidas, falsos positivos, custo de decisão, tempo humano e velocidade comparável ficaram sem medição. Foram 300, 600, 480 e 210 consultas por execução das matrizes de ordenação inicial, cauda, leitura e transferência, respectivamente. Cada matriz rodou duas vezes com as mesmas entregas. A primeira usou nomes diferentes de pasta nos recibos. Tempos observados de preparação automática completa por produto entre 115 e 162 ms, com sincronização e conferência local, sem comparação de desempenho. Claude CLI Opus 5.6 medium em quatro execuções de desenvolvimento, cerca de US$ 5,47 reportados, 1.784.780 tokens incluindo cache e 933 s somados. Sem medição financeira dos demais agentes.

Manifestos SHA-256 de desenvolvimento e transferência, respectivamente, `af4875e520c7aea8e2081ea7cdf4d767adde28c749a9b1e3b3e05cfa6a4d9584` e `daf0c7ab592e8a21192ed3edd580aacfcf27f99d8a5fa026d6741c261f23bd38`. Recibo de transferência `876af30818df942123a1681b2b8818a40d11a40b22d5dc154a86869e1f0d9eac`. Os testes públicos exercitam o contrato sem expor as perguntas. Próxima prova em lote novo com operadores, incluindo ausência de resposta e comparação com a base anterior nas mesmas dez vagas.
