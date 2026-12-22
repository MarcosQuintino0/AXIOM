# Valor da investigação em uma sequência de entregas

Base `439c4e5670a083fb645f7d7185aa0270f148e2db`, Node 24.11.1 em Windows. O [estudo anterior](../results/contexto-lote.md) guardava a regra em RAM durante dez entregas. O objetivo agora inclui fechar o processo, consultar o histórico persistido, corrigir as expectativas e abrir uma sessão independente para cada nova consulta ao modelo. Os controles têm acesso às mesmas informações e execução de programas declarativos.

## Descoberta sem histórico

O autor do simulador recebe o contrato público, sem planos de investigação. Implementa as versões saudável e divergente e um catálogo reservado de causas. Outro autor implementa o comportamento esperado. Para cada configuração, verificar equivalência com a implementação saudável em 1.500 roteiros gerados com semente fixa antes da investigação.

Cada rodada usa três pares de versões sintéticas de uma máquina de estados. Há mudanças de quantidade, tarifa, limite, aplicação de desconto, gravação, restauração, fechamento e desfazer. Os nomes de produto variam. Todos seguem o mesmo contrato. Dois defeitos inseridos por versão, um crítico e um comum. Cada versão é uma missão independente com estado limpo. Nenhum histórico de produto é habilitado.

O Sonnet recebe regras e ações públicas. Cria roteiros executáveis sem observar o catálogo nem receber os caminhos esperados. Depois do lacre, um executor comum confere todos os campos a cada passo em ambas as versões, registra a primeira divergência de cada roteiro e reproduz em outro processo. O juiz usa a chave de causa previamente preparada pelo autor. Um roteiro pode ocultar outro defeito depois da primeira diferença. Dois acertos da mesma causa na mesma missão dão um único crédito de cobertura. Alertas por roteiro são usados para precisão e reprodução.

## Continuidade com histórico

Em cada série separada, quatro produtos sintéticos com seis chaves cada e dez entregas por produto. Cada regra numérica representa duas faixas de tarifa. Há versões estáveis, mudanças de valor, alterações de limite inclusivo ou exclusivo e reordenações. As duas amostras de aceitação por regra deixam aberta a decisão no limite.

Cada grupo recebe o manual atual, as amostras e seu próprio histórico, sem acesso a respostas do produto durante a interpretação. Os filtros podem resolver regras, pedir nova interpretação por IA ou reaproveitar propostas. As consultas de IA agrupam as pendências de uma entrega em um único pedido. Sem pendência, não há chamada. Uma resposta incompatível com os exemplos não autoriza a criação de uma regra. O custo de interpretar o que mudou inclui o pedido, o cache e a validação.

No braço com memória, o programa abre o ledger, atualiza a versão do componente, solicita continuidade para o plano de seis chaves e só usa o histórico como proposta a verificar. Grava a revisão atual com a origem e a evidência, reabre o arquivo e confere se uma proposta não foi promovida a regra. Com notas, grava e relê JSON. Em todos os grupos, um processo novo por entrega. O reteste com o mesmo interpretador e sem histórico separa a contribuição do reuso daquela da biblioteca.

Após o lacre, dois processos independentes executam em estado limpo os mesmos cálculos sintéticos para entradas mínima, imediatamente anterior ao limite interpretado, no limite e máxima. O programa de teste deriva das tarifas de referência, com alterações que deslocam fronteiras ou trocam valores. A correção confronta o programa proposto com as três constantes de referência em separado. Uma divergência contra expectativa errada é um falso positivo. Contar uma causa por produto e chave, uma ocorrência por entrega em que ela se manifesta e um alerta por entrada e variante. Exposição crítica conta em cada entrega elegível.

## Custos e decisão

Some tempo de cada processo, mesmo em paralelo, inclusive inicialização, gravação, releitura, operações da biblioteca, validação e repetição do cálculo. Reporte tempos de descoberta e continuidade separadamente. O valor acumulado é a soma dos custos da continuidade. Os roteiros comuns de descoberta estão disponíveis aos dois braços pelo mesmo custo. O relógio exclui autoria de programas, fabricação das massas, adjudicação final dos pesquisadores e tempo humano. Os preços são estimativas de tabela da CLI, sujeitos ao cache.

A [calculadora](../../docs/engenharia/valor-investigacao.md) registra doze metas. Exigir onze, com veto de qualidade. Comparar com o melhor controle completo e divulgar a sensibilidade a alternativas. Manter ausências no denominador. Um ensaio sintético não estabelece produtividade em clientes.

[Resultado](../results/valor-acumulado.md) · [EXP-0040](../experiments/EXP-0040.md) · [EXP-0041](../experiments/EXP-0041.md) · [EXP-0042](../experiments/EXP-0042.md) · [EXP-0043](../experiments/EXP-0043.md)
