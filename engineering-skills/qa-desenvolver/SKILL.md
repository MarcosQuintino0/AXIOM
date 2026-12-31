---
name: qa-desenvolver
description: Desenvolver a própria AXIOM, criar ou alterar skills, implementar melhorias, conduzir experimentos, validar mudanças e preparar PRs ou uma candidata do kit. Commit, push, integração e publicação exigem autorização explícita do usuário. Recuse operações expressamente proibidas. Para investigar uma aplicação use qa-investigar.
---

# Desenvolver a AXIOM

1. Confira as instruções locais e as autorizações explícitas já concedidas pelo usuário para este destino e operação. Uma restrição posterior prevalece. Nunca transfira uma autorização para outro projeto. Confirme o pedido e o repositório. Uma solicitação de análise ou planejamento termina na recomendação. Para implementação, confirme o repositório, a branch e as regras de versionamento do destino. Pergunte ao usuário apenas o que faltar. Confira o remoto de envio e localize branches e alterações anteriores. Use um checkout isolado quando houver trabalho em andamento.
2. Consulte os [ADRs](../../docs/arquitetura/decisoes/README.md) pertinentes. Registre escolhas duradouras no mesmo PR, em `AAAA-MM-DD-assunto.md`, e indique o impacto na versão. Uma mudança rotineira usa o padrão vigente. Defina o efeito observável e o risco da mudança. Escolha as [validações](../../docs/governanca/qualidade.md) antes de editar. Quando a entrega só vale se um resultado melhorar, ou quando o comportamento de descoberta mudar (mesmo em correção), [meça antes de consolidar](../../docs/governanca/experimentos.md): meta e regra de parada antes, protótipo com poucos testes e as travas de segurança passando, e avaliação do experimento só se passar. Crie uma skill de uso em `skills/` e uma interna em `engineering-skills/`. O gerador cria na pasta de uso. Para uma interna, mova o original antes da validação e confirme o grupo nos [perfis](../../docs/perfis.md). Use o nome do campo `name`, descrição de uso e instruções de escopo. Teste um pedido que deve ativá-la e outro que pertence a uma skill existente.
3. Implemente uma mudança por vez. Atualize testes e documentação. Se a mudança afetar o uso ou o processo, crie `mudancas/AAAA-MM-DD-assunto.md` e não edite o CHANGELOG. Confira o diff e selecione arquivos explicitamente. Abrir ou atualizar um PR exige autorização explícita. Cada commit ou push exige autorização explícita do usuário para a operação, o repositório e a branch. Agrupe mudanças relacionadas para evitar filas de CI desnecessárias. Com autorização explícita, abra um PR em rascunho para `develop`, preencha o [modelo](../../.github/pull_request_template.md) e inclua evidências e limitações reais.
4. Peça a outro agente que revise o diff final contra a base, sem alterar arquivos, fazer push ou integrar. Registre achados e soluções. Corrija as falhas, repita as verificações afetadas e atualize o PR somente com autorização explícita. Aguarde as verificações obrigatórias da CI do PR no SHA revisado. Interrompa repetições sem nova hipótese. Em bloqueio real, mantenha o PR aberto e explique a pendência.
5. Integrar um PR exige autorização explícita do usuário. Com ela, verifique a revisão exata e confirme o resultado remoto. Após o merge, atualize as referências e confirme o commit em `origin/develop` seguindo a [conferência de entrega](../../docs/governanca/branches.md#conferência-de-entrega). Informe PR, commit, testes, riscos, estado da main e o estado observado da CI. Encerre sem aguardar a suíte completa da develop. Registre uma falha já visível. Para preparar uma entrega, siga [versionamento](../../docs/governanca/versionamento.md). Aprovar a develop não autoriza publicar.

## Aprendizados de engenharia

Ao alterar uma skill ou ferramenta neste checkout, consulte se pertinente `npm run engineering -- lessons qa-planejar plano`, substituindo skill e termos. Verifique o relatório, formule a hipótese e cite o ID utilizado no PR. Nunca envie notas para avaliações cegas. Ao concluir, registre também tentativas sem ganho que possam evitar retrabalho. Siga o [ciclo de medição](../../docs/engenharia/feedback.md) para pesquisar, registrar e validar. Use testes focais ao iterar. A CI seleciona os testes do PR e executa a suíte completa em segundo plano após o merge na develop.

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

## Laboratório fora do computador

Antes de subir sistema, banco, navegador ou teste pesado, peça a vaga pela
[fila do laboratório](../../docs/engenharia/fila-laboratorio.md), com
`npm run lab`. Ela escolhe entre o servidor do operador e o computador e para os
contêineres no fim. Informe o que vai subir e quanto usa. Para montar no
servidor, siga o
[laboratório em outra máquina](../../docs/engenharia/laboratorio-remoto.md).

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
- Use Node 24 e instale as dependências com `npm ci`. Antes do push, rode
  `npm run antes-de-enviar` e registre as verificações executadas. Não rode
  nem peça a outro agente que rode a suíte completa da AXIOM localmente.
  Essa regra inclui comandos de cobertura e perfis que executam a suíte. Para
  rodar um teste direcionado que lê o build, execute `npm run build` antes de
  `node --import tsx --test tests/GRUPO/ARQUIVO.test.ts`. A validação isolada dos
  contratos das skills é `npm run validar:skills`.

## Limites

Frontend e backend são somente leitura durante o QA. Cada commit ou push exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Mantenha a CLI investigativa em somente leitura para Git.

## Encerrar a tarefa

Informe PR, commit, testes e pendências. Remover worktrees ou branches exige autorização explícita do usuário. Preserve o trabalho de outras sessões.
