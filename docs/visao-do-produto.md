# Engenharia de qualidade com autonomia supervisionada

A AXIOM ajuda o profissional de qualidade a transformar uma demanda em uma entrega confiável. O agente deve entender o produto, planejar, executar o trabalho autorizado e mostrar o que conseguiu demonstrar. O QA mantém o controle sobre permissões, decisões críticas e publicação.

## Como reconhecer um bom resultado

| Pedido | Entrega útil | Como conferir |
| --- | --- | --- |
| Validar uma correção | Parecer por versão, regressões examinadas, provas e lacunas | Reproduzir o comportamento e conferir a regra aplicável |
| Automatizar uma tela ou API | Testes executáveis e sustentáveis | Rodar de novo e verificar se detectam uma mudança relevante sem acusar o comportamento correto |
| Investigar lentidão | Medição, projeto k6 quando pertinente, hipótese de gargalo e comparação autorizada | Repetir com a mesma carga, controlar variação e preservar o resultado funcional |
| Avaliar segurança defensiva | Achados verificáveis dentro da autorização | Conferir escopo, evidências e falsos positivos segundo as regras de engajamento |
| Conhecer um produto | Regras, procedimentos e dúvidas com origem, escopo e versão | Verificar validade, uso correto e esforço poupado em outra tarefa |

Cada especialidade pode trabalhar sozinha. Uma investigação pode revelar um bom candidato à automação. A evidência acompanha a sugestão. Executar a próxima missão depende do pedido e das permissões dela. Consulte os [limites de performance](performance/escopo.md) e [segurança](seguranca/escopo.md).

## Como escolher a próxima melhoria

1. Descreva o trabalho que o QA precisa concluir. Identifique onde ele precisou intervir ou refazer algo.
2. Verifique se faltaram informações, dados, execução, interpretação ou prova. Uma etapa sem registro pode ser um defeito da medição.
3. Compare uma mudança por vez com uma referência congelada. Confira qualidade, perdas, minutos humanos, tempo de máquina e custo por entrega aceita. Trate o que não foi medido como desconhecido.
4. Valide o benefício em novos casos antes de generalizar. Preserve casos anteriores como regressão e mantenha a reserva separada. Siga a [política de experimentos](governanca/experimentos.md).

O agente pode gastar mais quando o ganho justifica o custo. Uma conclusão inconclusiva bem fundamentada protege o QA de aprovar sem evidência. Registre o bloqueio e a menor ação necessária para continuar.

## Primeira aplicação

Na fila de chamados, acompanhar a passagem do contexto preparado até uma verificação local revisável. Medir separadamente a disponibilidade do fluxo, a qualidade do parecer e o trabalho humano. O [piloto QA07](../evals/experiments/2026-12-28-qa07.md) examina o registro de execução em ambiente sintético. Suas métricas não certificam as outras especialidades.
