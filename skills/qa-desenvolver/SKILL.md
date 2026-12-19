---
name: qa-desenvolver
description: Desenvolver o próprio QA Intelligence, criar ou alterar skills, implementar melhorias, conduzir experimentos, validar e integrar PRs na develop ou preparar uma candidata do kit. Publicar exige autorização específica. Recuse operações expressamente proibidas. Para investigar uma aplicação use qa-investigar.
---

# Desenvolver o QA Intelligence

1. Confirme o pedido e o repositório. Uma solicitação de análise ou planejamento termina na recomendação. Para implementação, leia [AGENTS.md](../../AGENTS.md) e [branches](../../docs/governanca/branches.md). Confira o remoto de envio, atualize as referências e use `npm run entrega` para localizar branches, alterações e reservas anteriores. Use um checkout isolado quando houver trabalho em andamento.
2. Consulte os [ADRs](../../docs/arquitetura/decisoes/README.md) pertinentes. Registre escolhas duradouras no mesmo PR e indique o impacto na versão. Uma mudança rotineira usa o padrão vigente. Defina o efeito observável e o risco da mudança. Escolha as [validações](../../docs/governanca/qualidade.md) antes de editar. Para pesquisa, siga o [protocolo experimental](../../docs/governanca/experimentos.md) e congele a referência antes de testar. Para uma nova skill, crie uma pasta em `skills/`, com nome igual ao campo `name`, descrição de uso e instruções de escopo. Teste um pedido que deve ativá-la e outro que pertence a uma skill existente.
3. Implemente uma mudança por vez. Atualize testes, documentação e a seção pendente do CHANGELOG conforme o efeito. Confira o diff e selecione arquivos explicitamente. Faça commit e push de cada etapa coerente na branch da tarefa sem pedir autorização no QA Intelligence. Agrupe mudanças relacionadas para evitar filas de CI desnecessárias. Abra um PR em rascunho para `develop`, preencha o [modelo](../../.github/pull_request_template.md) e inclua evidências e limitações reais.
4. Peça a outro agente que revise o diff final contra a base, sem alterar arquivos, fazer push ou integrar. Registre achados e soluções. Corrija as falhas, repita as verificações afetadas e atualize o PR. Interrompa repetições sem nova hipótese. Em bloqueio real, mantenha o PR aberto e explique a pendência.
5. Siga [a integração](../../docs/governanca/desenvolvimento.md) para verificar a revisão exata, sair de rascunho, integrar e confirmar o resultado remoto. Informe PR, commit, testes, riscos e estado da main. Para preparar uma entrega, siga [versionamento](../../docs/governanca/versionamento.md). Aprovar a develop não autoriza publicar.

## Aprendizados de engenharia

Ao alterar uma skill ou ferramenta neste checkout, consulte se pertinente `npm run engineering -- lessons qa-planejar plano`, substituindo skill e termos. Verifique o relatório, formule a hipótese e cite o ID utilizado no PR. Nunca envie notas para avaliações cegas. Ao concluir, registre também tentativas sem ganho que possam evitar retrabalho. Siga o [ciclo de medição](../../docs/engenharia/feedback.md) para pesquisar, registrar e validar. Use testes focais ao iterar e mantenha a suíte completa na entrega.

## Escolha de contexto e evidências

Use o [mapa por tipo de mudança](../../docs/engenharia/consolidacao.md).
Em correções, demonstre a falha e a aprovação com o mesmo teste. Verifique
compatibilidade de sessões, indisponibilidade das ferramentas e fronteiras
afetadas. Ao alterar as regras de engenharia, examine `policy.json` em
`artifacts/engineering/` e peça ao revisor que confira também exclusões,
workflows, comandos e casos negativos. Para medições locais, registre a
revisão e diferencie dado ausente de zero.

## Registros de engenharia e conhecimento de produto

Código, testes e exemplos sintéticos ficam no checkout da tarefa. Notas em
`evals/aprendizados/` e relatórios sanitizados em `evals/results/` registram a
engenharia da ferramenta. Base de conhecimento, catálogos, missões e riscos
planejados de um produto ficam na pasta de QA privada, fora deste repositório.
Não copie regras, critérios ou evidências de produto para notas, testes, massas
ou PRs. Escreva casos genéricos, sem reproduzir um laboratório ou cliente.

Material privado só entra com adesão explícita do operador, fonte e escopo
autorizados e a mesma entrega, nunca em avaliação cega. Use as concessões já
feitas na chamada e mantenha o produto em somente leitura. Sem essa
autorização, use `examples/product-map/` ou massa sintética em pasta temporária
e declare o comportamento com dados reais como sem medição. Consulte o
[mapa de cobertura](../../docs/mapa-cobertura.md) e o
[risco planejado](../../docs/risco-planejado.md) ao alterar esses fluxos.

## Código e verificação

- Use TypeScript estrito e siga os
  [padrões de engenharia](../../docs/engenharia/padroes.md). Escreva novos
  identificadores, comentários, TSDoc, títulos de testes e mensagens técnicas em
  inglês. Preserve os contratos localizados apresentados ao usuário.
- Localize os pontos afetados no
  [mapa de módulos](../../docs/engenharia/arquitetura.md). Exercite o fluxo
  pela entrada que o usuário usa, com dados sintéticos. Para acrescentar uma
  capacidade, siga o [roteiro de extensão](../../docs/engenharia/extensao.md):
  declare `capability.json` na pasta da área, rode
  `npm run architecture:index` e não edite o coordenador.
- Consulte os [limites de qualidade](../../docs/engenharia/qualidade.md).
  Verifique responsabilidades, ciclos, nomes, conversões de tipos e duplicações.
  Corrija novos excessos na origem. Use `npm run lint:prune` apenas para reduzir
  a dívida existente. Na revisão, confira as regras alteradas e os testes
  negativos que demonstram a rejeição de regressões.
- Use Node 24 e instale as dependências com `npm ci`. Para alterações de código
  ou processo, use `npm run check` e registre as verificações executadas. Para
  rodar um teste direcionado que lê o build, execute `npm run build` antes de
  `node --import tsx --test tests/GRUPO/ARQUIVO.test.ts`. A validação isolada dos
  contratos das skills é `npm run validar:skills`.

## Limites

Frontend e backend são somente leitura durante o QA. Fora do fluxo autorizado do QA Intelligence, cada commit ou push exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Mantenha a CLI investigativa em somente leitura para Git.

## Encerrar a tarefa

Siga o [fechamento dos worktrees](../../docs/governanca/branches.md#fechamento-dos-worktrees). Após o fetch, confira o SHA da revisão e use `npm run entrega -- --confirmar SHA_DO_MERGE` com o commit integrado do PR. De fora da pasta, [remova o worktree temporário da tarefa](../../docs/governanca/branches.md#limpeza-no-fechamento) antes de limpar a branch própria. Confira o inventário final e justifique o que precisar ficar. Em bloqueio, informe o trabalho pendente e seu caminho. Se uma branch já integrada tiver alterações posteriores, preserve-as para revisão. Ao integrar uma skill de conhecimento, confira que o cadastro e a consulta funcionam sem arquivos exclusivos do worktree original.
