# 2026-12-25-ci-testes-da-mudanca · Cada PR roda os testes ligados à mudança

Estado · Aceita · 2026-12-25

Substitui [CI em partes conforme a mudança](2026-12-25-ci-em-partes.md).

## Contexto

Todo PR com código pronto rodava a suíte inteira. O tempo de espera crescia junto com o projeto. Uma busca por imports não serve para escolher: muitos testes rodam o programa compilado, leem documentos ou listam pastas. Uma lista de dependências versionada no repositório geraria conflito entre branches.

## Decisão

**Gravar.** Em uma execução completa, um [gravador](../../../scripts/ci/trace.mjs) anota, por arquivo de teste e incluindo os processos filhos, os arquivos carregados, lidos ou consultados (mesmo os que não existem) e as pastas listadas. O que foi usado em `dist/` conta como a origem em `src/`.

**Pontos cegos sempre rodam.** O teste que inicia um processo que o gravador não acompanha fica marcado e roda em todo PR: um Node sem o gravador, outro programa que trabalha dentro do repositório ou recebe um caminho dele, um worker criado a partir de texto, um atalho para dentro do repositório. Git em pasta temporária não lê o repositório. `git rev-parse` e `git log` só leem o histórico, e encerrar um processo com `taskkill` não lê nada. O navegador só abre o que o teste entrega, e o endereço de um arquivo do repositório é anotado. O serviço do esbuild que o tsx usa só transforma o texto já lido.

**Guardar.** Depois de cada merge, a develop roda a suíte completa no Linux e no Windows. Só se tudo passar, um trabalho junta as anotações e salva um mapa por sistema no cache do GitHub, com o SHA medido. O mapa não é versionado. Um PR contra a develop lê os caches da develop e não consegue gravar neles ([regras de acesso ao cache](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)). No escopo do próprio PR o limite não vale: um PR que mude o workflow de propósito e depois desfaça pode deixar um mapa forjado para si, e a suíte completa depois do merge é a rede.

**Decidir.** O plano, copiado da base do PR, compara a árvore do SHA de cada mapa (e a da base) com a que está sendo testada. Roda o teste que usou um arquivo alterado, que listou uma pasta onde algo apareceu ou sumiu, que é marcado ou que não está em algum dos dois mapas. A lista é a mesma nos dois sistemas. Roda tudo quando falta um mapa, o mapa é inválido, o SHA não existe, a escolha fica vazia, o PR é para a main ou muda o que instala, compila, escolhe ou roda os testes (pacotes, `tsconfig*`, `.github/`, `scripts/ci/`, o executor em `scripts/engineering/`, `scripts/copy-assets.ts`, `scripts/clean-build.ts`, `quality/serial-files.json`, `.gitattributes`).

**Aprovar.** `Aprovação` e `Aprovação Windows` continuam reprovando quando um arquivo do plano não roda exatamente uma vez. No Windows, a análise estática só roda no modo completo e depois do merge: no PR com escolha ela repetiria a do Linux e demoraria mais que os testes escolhidos. A cobertura das linhas alteradas continua obrigatória: todo teste que carrega um arquivo alterado está na escolha, e linha sem execução reprova.

**Depois do merge.** A execução completa em andamento nunca é cancelada, porque se perderiam o resultado e o mapa. O GitHub guarda só uma à espera e a troca pela mais nova, que contém a anterior: não se perde defeito, apenas a indicação de qual dos merges o trouxe. O Windows usa no máximo 4 máquinas nessa hora, para sobrar para os PRs.

**Proteger a develop.** `npm run integrar` recusa quando a última execução completa concluída de um dos dois workflows falhou ou quando não consegue consultar. O PR que conserta usa `--conserta-develop`.

O modo só de texto, a lista `quality/text-tests.json` e a escolha por imports na CI deixam de existir. `npm run antes-de-enviar` segue os imports para escolher poucos testes locais. Continuam valendo da decisão anterior: as partes por tempo medido, o plano vindo da base, a cobertura juntada uma só vez pelo c8, uma aprovação por workflow e a confirmação `--confirmar-gates`.

## Consequências

O tempo de um PR passa a depender do tamanho da mudança. Sem mapa, por falha na develop ou cache apagado depois de 7 dias sem uso, o custo volta ao da suíte completa.

O limite do método: o mapa mostra o que o teste usou quando foi medido. Um arquivo lido só em uma condição que não aconteceu naquela medição, ou um programa que leia o repositório sem receber caminho nem pasta dele, fica de fora. A execução completa depois do merge é a rede para isso, e a develop vermelha segura as próximas integrações.
