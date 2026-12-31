# Estratégia da AXIOM

A [visão](VISION.md) define o trabalho do QA. O [mapa de capacidades](docs/README.md) identifica o que já existe. O [roadmap](ROADMAP.md) organiza a próxima entrega.

## Como escolher uma melhoria

1. Comece por uma decisão recorrente do QA. Identifique o produto, o trabalho manual e a consequência de errar.
2. Percorra a jornada existente. Reuse o painel, a CLI ou a skill que já atende a tarefa. Preserve as diferenças entre produto conectado, laboratório e demonstração.
3. Garanta que a evidência leva à conclusão certa mesmo com dados parciais. Prefira uma regra verificável para identificar o caso. Use IA quando a interpretação ainda custar trabalho.
4. Entregue uma mudança reversível com exemplo, teste de erro e limites documentados. Registre decisões duradouras nos [ADRs](docs/arquitetura/decisoes/README.md). Atualize a orientação que mudou no mesmo PR.

## Como avaliar valor

Acompanhar inicialmente quantas vezes o operador precisou reexplicar o contexto por tarefa e quantos minutos ativos gastou por triagem aceita. Contar também o total de casos, os inconclusivos e as decisões erradas. Comparar tarefas equivalentes, com as mesmas fontes e permissões. Uma queda de tempo com piora de qualidade ou casos omitidos não comprova ganho. Sem medição, declarar o benefício esperado.

A [agenda de investigação funcional](docs/engenharia/agenda-investigacao.md) mantém os critérios específicos da pesquisa. Suas pausas não suspendem a evolução geral da plataforma.
