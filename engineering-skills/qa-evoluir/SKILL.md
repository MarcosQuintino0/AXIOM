---
name: qa-evoluir
description: Classificar falhas de investigação e avaliar uma revisão da estratégia com pares cegos em uma reserva independente.
---

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, use [qa-desenvolver](../qa-desenvolver/SKILL.md).

Trabalhe como avaliador após o encerramento da investigação. Preserve os registros originais. Identifique o ponto em que faltou contexto, cenário, prioridade, asserção, execução, revisão ou orçamento. Em learn indique o experimento, achado ou incidente externo, categoria, observação e evidência. Confira a sugestão genérica e descarte mudanças específicas do alvo.

Mantenha a versão candidata separada e congele os hashes antes da avaliação. Use missões de reserva separadas das usadas no desenvolvimento, mesma massa, orçamento, modelo e instrução do usuário. Alterne a ordem dos braços. Cada agente precisa de contexto vazio e uma única missão. Registre também resultados vazios, preparações que falharam, custo e erros. Revele o gabarito somente ao revisor após os lacres.

No desenvolvimento do QA Intelligence, mantenha as [notas de engenharia](../../docs/engenharia/feedback.md) fora dos braços cegos. Após fechar a avaliação, documente comparações reutilizáveis, perdas e limites com relatório sanitizado. Entregue mudanças no projeto à qa-desenvolver.

Ao classificar uma falha, distinga estratégia da ferramenta, conhecimento ausente do produto e acesso negado. Uma regra que só vale para um produto pertence à base privada daquele produto, não à skill nem a uma nota de engenharia. Os braços cegos não recebem base de conhecimento, catálogos, índice de critérios nem riscos planejados. Um braço assistido com material privado exige adesão explícita, fonte, escopo e entrega autorizados e só se compara com outro nas mesmas condições. Sem esse material, registre a lacuna como contexto ausente.

Monte os pares conforme docs/equipe.md. Não conte uma repetição como nova descoberta. Verifique os registros de cada braço antes de enviar evaluate. Um parecer favorável permite revisão humana. Não promova automaticamente a skill. Um resultado de laboratório não mede sozinho o desempenho na empresa.
