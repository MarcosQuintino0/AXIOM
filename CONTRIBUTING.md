# Como alterar a AXIOM

A [política de autorização](AGENTS.md) distingue o desenvolvimento do projeto de uma missão sobre outro sistema. Use a skill interna [qa-desenvolver](engineering-skills/qa-desenvolver/SKILL.md) para conduzir o trabalho. Em uma análise solicitada sem implementação, entregue apenas o diagnóstico.

```mermaid
flowchart LR
  D[develop atual] --> B[Branch codex por tarefa]
  B --> P[PR em rascunho]
  P --> Q{Testes e revisão}
  Q -->|Pendência| B
  Q -->|Aprovado| I[Integração na develop]
  I --> R[Relatório da candidata]
  R --> A{Autorização específica}
  A -->|Sim| M[main]
  A -->|Ainda não| R
```

Durante a iteração use testes direcionados e o [ciclo de medição](docs/engenharia/feedback.md). Laboratório, medição ou contêiner usado por uma sessão de IA passa pela [fila do laboratório](docs/engenharia/fila-laboratorio.md).

Ao concluir, cite no PR as observações reutilizadas ou novas e as limitações. Uma nota só é necessária quando houver aprendizado reutilizável.

1. Confira [branches e isolamento](docs/governanca/branches.md). Comece com a develop remota atualizada.
2. Defina os [critérios de qualidade](docs/governanca/qualidade.md). Para hipóteses experimentais, registre [referência e orçamento](docs/governanca/experimentos.md).
3. Consulte os [padrões de engenharia](docs/engenharia/padroes.md) e o [mapa da arquitetura](docs/engenharia/arquitetura.md). Para uma nova capacidade, siga o [guia modular](docs/engenharia/modulos/README.md) e o [roteiro de extensão](docs/engenharia/extensao.md). Use Node 24 e `npm ci`. Para testes de navegador, instale o Chromium com `npx playwright install chromium --only-shell`. Rode os testes afetados e `npm run antes-de-enviar` antes do push. Não rode a suíte completa da AXIOM localmente. Quando a entrega afetar o uso ou o processo, crie um arquivo em [mudancas](mudancas/README.md). Decisões, experimentos e aprendizados novos usam `AAAA-MM-DD-assunto.md`.
   Nos testes deste projeto e nas suítes geradas, não altere um esperado, não afrouxe uma comparação e não pule um caso só para passar. Mostre a regra que sustenta a correção e peça a revisão de outro agente. Ao mudar um formato da V3 de automação, atualize os [contratos](docs/automacao-v3.md) e mantenha a leitura do formato anterior.
4. Siga o [procedimento de PR e integração](docs/governanca/desenvolvimento.md). A automação de verificação é somente leitura. O agente aguarda a revisão e as verificações obrigatórias do PR. Após o merge, confirma o commit e informa o estado da CI da develop sem esperar a suíte completa terminar.
5. Consulte [versionamento e entregas](docs/governanca/versionamento.md) antes de propor uma publicação.

Para a própria AXIOM, faça commit e push na branch da tarefa sem nova autorização. Nos demais projetos, exija autorização explícita para cada operação. Use `npm run entrega` após atualizar as referências, no início e no fechamento. Registre [decisões duradouras](docs/arquitetura/decisoes/README.md) no mesmo PR. Mudanças rotineiras seguem o ADR vigente. O [roadmap](ROADMAP.md) separa entregas de hipóteses futuras.
