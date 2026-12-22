# Calibração do laboratório de continuidade

[EXP-0056](../experiments/EXP-0056.md) · [Referência](../baselines/continuidade-laboratorio.md) · 22/12/2026

## O que mudou na medição

A revisão independente encontrou dois erros mesmo com os primeiros 53 testes aprovados. Um caminho que nunca expunha o defeito podia confirmar a correção. Uma orientação válida para o primeiro registro podia aparecer sem restrição para o segundo. O laboratório passou a comparar o mesmo roteiro nas duas versões e a filtrar a pista pela data de cada registro antes de devolvê-la. A sessão guarda uma cópia do escopo que recebeu.

| Verificação no laboratório externo | Evidência final |
| --- | --- |
| Distribuição sintética planejada | 4 fáceis, 6 intermediários, 5 difíceis, 3 muito difíceis, 1 saudável e 1 inconclusivo |
| Testes técnicos | 63 passaram, incluindo oito caminhos que não comprovam o reparo e dois testes adicionais de histórico |
| Ponte de ferramentas com cliente programado | 20 processos, 40 verificações, 80 observações incluindo repetição |
| Solicitações inválidas antes da abertura ou após o encerramento | 40 de 40 rejeitadas |
| Identidade do defeito trocada com total preservado | Relatório rejeitado |

As dificuldades foram atribuídas pelos autores. As duas versões usam um simulador determinístico. A concorrência é representada por intercalação de ações. Uma revisão independente recalculou os valores a partir das regras e apontou três descrições a esclarecer antes do ensaio. O operador conferiu as revisões, os comprovantes e as observações novamente após as entregas.

## Cliente de IA em dez sessões novas

Claude Code, Sonnet 5.6, esforço médio, cinco atendimentos por história. Cada processo viu o chamado do momento e pôde consultar fontes, histórico e executar ações pelo adaptador local. As orientações ficaram disponíveis após o encerramento. Somente duas histórias independentes.

| Indicador | Resultado |
| --- | --- |
| Processos com término normal, recibo e entrega | 10 de 10 |
| Desvios reproduzidos | 18 de 18 |
| Controle saudável e caso sem regra suficiente | 1 de 1 em cada categoria |
| Consultas ao histórico do laboratório | 10, com pistas disponíveis em 2 sessões |
| Chamadas ao adaptador | 53, nenhuma rejeitada por inteiro |
| Erros internos recuperados | 5 de 31 roteiros sem observação e uma consulta com identificador inválido |
| Tokens de entrada, leitura de cache, gravação de cache e saída | 106 + 266.385 + 54.369 + 9.962 = 330.822 |
| Preço estimado pelos recibos | US$ 0,3439465 |
| Tempo somado de processos | 133,84 s |

Não somar o tempo dos processos como duração de parede. O custo não inclui engenharia, autoria, julgamento ou trabalho humano. O controle de chamadas precisa inspecionar os itens dentro de cada lote. Considerar só a rejeição integral ocultaria os seis erros recuperados.

## Decisão

Manter a calibração no laboratório externo. Os registros estavam indicados, as ações eram poucas e todos os casos foram resolvidos. Essa amostra tem pouca capacidade para diferenciar estratégias de descoberta. Ensaiar chamados abertos em que seja preciso escolher registros e sequências, preservando também casos simples e controles.

O histórico aqui era um filtro experimental com tópicos fornecidos pelo operador. A consulta não prova que a pista foi útil. A skill do produto e a busca documental do kit não participaram. Não houve comparação com o prompt profissional, ganho de qualidade, economia demonstrada ou uso da reserva cega. Nenhuma alteração no produto.

## Chamado aberto

No [EXP-0057](../experiments/EXP-0057.md), o cliente recebeu uma lista de oito registros e escolheu roteiros em três processos separados, com rotação da lista. A comparação prévia de 5.461 roteiros por registro, 43.688 combinações ao todo, mostrou dois desvios distintos e seis controles estáveis. A revisão dos recibos confrontou os valores da sequência efetivamente executada com a versão corrigida.

| Indicador | Resultado |
| --- | --- |
| Causa de fronteira | 3 de 3 oportunidades |
| Causa dependente da ordem das ações | 1 de 3 oportunidades |
| Controles com conclusão correta | 18 de 18 oportunidades |
| Chamadas, roteiros e erros de operação | 27 chamadas, 116 roteiros, zero erros de operação |
| Tokens, preço estimado e tempo somado | 192.161 tokens, US$ 0,2672889 e 90,82 s |

As duas perdas ocorreram antes de expor a divergência. A IA consultou a regra e testou o registro afetado. Nenhuma sequência escolhida nessas duas sessões fez o desvio aparecer. A próxima hipótese é medir a escolha de combinações e a ordem das ações com orçamento equivalente em casos inéditos. Distinguir quantos registros foram tocados, quantos defeitos se manifestaram e quantos foram comprovados.

São três repetições de um único chamado de desenvolvimento e duas causas distintas. O domínio e o pedido mudaram em relação ao primeiro ensaio. Não atribuir a diferença ao formato isoladamente nem usar os números para comparar o kit com uma IA profissional. A referência de correção pertence ao mesmo simulador.
