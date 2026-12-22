# Estratégia de investigação funcional

[Visão](VISION.md) · [Objetivo permanente da investigação](docs/investigation-intelligence.md#objetivo-permanente) · [Prioridades](ROADMAP.md) · [Hipóteses](BACKLOG.md)

## Uma pergunta por rodada

1. Descrever a tarefa do QA, a limitação observada e a evidência. Verificar se o modelo ou uma ferramenta existente já resolve a tarefa.
2. Escolher a menor comparação capaz de refutar a hipótese. Fixar referência, mudança, casos, orçamento, métricas, danos inaceitáveis e condição de parada antes da execução.
3. Executar em pares equivalentes. Preservar tentativas negativas. Separar falha técnica, entrega de instruções, decisão e efeito funcional.
4. O avaliador julga sem conhecer os grupos. O responsável pela campanha consolida a evidência e recomenda confirmar, manter a referência ou encerrar. O proprietário prioriza a próxima hipótese.
5. Registrar resultado e limitações nos [experimentos](docs/governanca/experimentos.md). Atualizar o [roadmap](ROADMAP.md) e o item correspondente do backlog com a decisão e um link para a prova.

## Ordem das decisões

No [Investigation Intelligence](docs/investigation-intelligence.md), separe localização de fontes, escolha de caminhos, diagnóstico e reprodução. Compare o uso da ferramenta ao mesmo modelo com pedido profissional, inclusive com notas e scripts simples quando viáveis. Meça a atuação de profissionais humanos em uma trilha própria. Mantenha separados o custo da primeira missão e o acumulado de uma sequência.

| Pergunta | Regra |
| --- | --- |
| A comparação é válida? | Isolamento, permissões, equivalência e coleta íntegra vêm primeiro. Uma campanha inválida não demonstra empate. |
| Houve dano? | Conferir perdas críticas, alertas refutados, precisão, inconclusivos e reprodução antes de aceitar ganho. |
| A descoberta melhorou? | Mostrar ganhos e perdas por família. O total pode ocultar a troca de um crítico por um defeito menor. |
| Quanto custou? | Incluir controles e tentativas falhas. Comparar tempo e tokens por resultado. Registrar carga humana separadamente. |
| O ganho se repete? | Confirmar em famílias inéditas antes de recomendar adoção. Para generalizar, aplicar os [critérios de excelência](docs/criterios-excelencia.md). |

## Limites de investimento

Manter uma hipótese funcional ativa por vez. Corrigir o mínimo para medir com segurança. Uma hipótese sem sinal fica arquivada até surgir evidência nova. Não selecionar apenas exemplos em que a referência perdeu. Preservar casos de desenvolvimento separados da reserva cega. Não transformar gabaritos em conhecimento de produto.

A comparação do pacote completo mede seu efeito conjunto. Atribuir ganho a um componente requer outra comparação variando apenas esse componente. A [fase 3.4](docs/engenharia/fase-3-4.md) testa o pacote atual. A entrega antecipada de regras permanece fora dela.
