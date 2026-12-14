# Aprendizado e laboratório

[Voltar ao índice](README.md) · [Ferramentas compartilhadas](ferramentas-compartilhadas.md)

O objetivo é entender se uma capacidade melhora a decisão do agente e se o benefício se mantém em outros produtos. A [avaliação V9](../validacao-v9.md) traz exemplos da diferença entre localizar um trecho de código e demonstrar um defeito funcional. Para conclusões de qualidade, continuam valendo os [critérios do projeto](../criterios-excelencia.md).

## Ideias de pesquisa

- [ ] **LAB-01 · Perfis de uso.** Comparar jornadas de quem está aprendendo, trabalha com atalhos, muda de ideia, interrompe uma operação ou volta no dia seguinte. A intenção do usuário permanece a mesma. O percurso pode revelar perda de estado ou dificuldade de recuperação.
- [ ] **LAB-02 · Padrões transferíveis.** Uma devolução depois do fechamento financeiro pode inspirar a pergunta “o que acontece quando a operação original já foi consolidada?”. O padrão é reutilizável em outros domínios. A resposta continua dependendo da regra particular de cada produto.
- [ ] **LAB-03 · Entender os defeitos perdidos.** Distinguir falta de informação, cenário ausente, prioridade, execução interrompida, observação incompleta, expectativa incorreta e erro de interpretação. Um agente que viu o resultado errado e deixou de compará-lo enfrenta uma dificuldade diferente de quem nunca chegou à operação.
- [ ] **LAB-04 · Transformar perdas recorrentes em propostas.** Se sucessivas investigações ignorarem alterações secundárias, o comparador de estados vira uma hipótese a estudar. Registrar também alternativas prontas e tentativas anteriores que não ajudaram. A frequência do problema por si só não comprova a utilidade da solução.
- [ ] **LAB-05 · Efeito da memória e das ferramentas.** Separar contribuição da busca textual, recuperação por significado, regras estruturadas, grafo, histórico e instrumentos de teste. Uma ferramenta pode ser boa em recuperar documentos e ainda assim não mudar nenhum teste escolhido.

## Perguntas que preservam a intenção original

| Dúvida | Evidência útil |
|---|---|
| A memória respeita o produto? | Dois produtos homônimos com regras opostas, inclusive sob consultas simultâneas, sem referências cruzadas |
| A informação ainda vale? | Fonte alterada, removida ou revogada, mudança de versão e atualização interrompida |
| A resposta é útil? | Fonte correta, exceção relevante recuperada, hipótese que mudou e teste que o agente decidiu executar |
| O agente encontrou algo novo? | Defeitos distintos confirmados, perdas, falsos positivos, repetição de defeitos históricos e casos inconclusivos separados |
| A capacidade generaliza? | Resultados em produtos e famílias de regras que não orientaram o desenvolvimento |
| O custo compensa? | Tempo e tokens de todos os agentes, custo de formar e manter a base, tempo até a descoberta e esforço de manutenção |

A [avaliação cega](../governanca/experimentos.md) não consulta memória externa. Uma comparação assistida teria outro rótulo, com conhecimento congelado antes dos casos reservados e sem respostas do gabarito. Versões comparadas precisam de condições equivalentes. Sem uma medição, o resultado fica desconhecido.

A referência histórica 43.1 está [registrada no projeto](../../evals/baselines/README.md). Estas perguntas não iniciam novas rodadas nem substituem a referência.
