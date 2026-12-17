# Histórico do QA Intelligence

## Ainda sem versão oficial

- O [fechamento dos worktrees](docs/governanca/branches.md#fechamento-dos-worktrees) exige conferir o que chegou à develop e registrar entregas pendentes antes de limpar branches.

- O [experimento de cenários](docs/engenharia/cenarios.md) recomenda comparações com uma variável alterada, separa regras em conflito e inclui um laboratório local de devoluções.

- O [piloto de cadastro](docs/engenharia/onboarding.md) inclui a skill qa-onboarding, prévia sem gravação, aplicação vinculada à revisão e seleção de contexto para planejar e investigar.

- O [módulo de segurança](docs/seguranca/modulo.md) adiciona o comando `qa seguranca`, o mapa determinístico da superfície, scanners em contêineres com triagem, o relatório HTML para leigos e as skills `qa-seguranca`, `qa-seguranca-codigo` e `qa-seguranca-relatorio`.
- O [mapa de funcionalidades](README.md#mapa-de-funcionalidades) reúne árvore, jornadas, conexões e critérios de revisão em um HTML offline. O comando `npm run funcionalidades` atualiza a cópia local e a CI gera outra a cada PR.

- O [mapa de cobertura por produto](docs/mapa-cobertura.md) separa frontend e backend, mostra lacunas por módulo e diferencia automação de resultado da execução.

- Os testes de segurança defensivos passam a fazer parte do escopo, limitados pelas [regras de engajamento](docs/seguranca/escopo.md). O [laboratório Aurora](docs/seguranca/laboratorio.md) oferece uma loja com várias empresas e falhas plantadas, no nível 8 de dificuldade, para desenvolver e avaliar o módulo de segurança. O gabarito fica fora do repositório.

- A [referência da investigação](evals/results/investigacao-20261214.md) fica congelada. A skill confere o plano e o saldo com `preflight`, verifica exclusões com `notContains` e identifica recusas em lotes independentes.

- A retomada rejeita registros de consumo inválidos antes de calcular o orçamento. O build recria a distribuição local.
- Os [controles de engenharia](docs/engenharia/consolidacao.md) protegem os requisitos mínimos, detectam asserções constantes e medem mudanças em scripts críticos separadamente.
- Os ensaios de mutação incluem orçamento e decisão de aprovação. O painel exibe consumo e tempo disponíveis e identifica exercícios assistidos.

- O [painel unificado](docs/engenharia/observatorio.md) reúne skills, evolução, arquitetura e qualidade em um HTML offline com o comando `npm run dashboard`.
- Os [122 avisos de manutenção](docs/engenharia/manutencao.md) foram tratados. Novos avisos bloqueiam a integração. Papéis de interface desconhecidos e estados de espera inválidos são rejeitados com erro explícito.

- A [base por produto](docs/engenharia/conhecimento-produtos.md) recebe exportações locais e guarda a vigência das fontes, conflitos e pareceres revisados. O mapa e a busca respeitam a visão autorizada.
- O [observatório](docs/engenharia/observatorio.md) preserva a ordem das rodadas. O laboratório exporta as medições para revisão. Os guias permitem [registrar leituras manuais](docs/engenharia/leitura-manual.md).
- A CI passa a exigir a cobertura diferencial mínima. A [integridade](docs/engenharia/integridade-testes.md) verifica perdas de asserções por teste. O [piloto de mutação](docs/engenharia/mutacao.md) aplica metas aos dois arquivos avaliados.

- O [mapa de dependências](docs/engenharia/mapa-dependencias.md) identifica crescimento por arquivo e mostra as razões para revisar cada área. A validação verifica fronteiras e decisões arquiteturais.
- A [trilha de evidências](docs/engenharia/evidencia.md) aponta a primeira lacuna observável. O [estudo dos guias](docs/engenharia/reproducao-guias.md) mede uma leitura independente e reproduz as ações no Chromium.

- O [laboratório de respostas](docs/engenharia/laboratorio-skills.md) separa executor e avaliação, registra custos quando disponíveis e compara perdas críticas por capacidade. O painel inclui 57 observações de desenvolvimento em três rodadas.
- As instruções de relato distinguem autoria e conclusão. A exploração explicita como restaurar o estado inicial antes de repetir um controle inválido.

- O catálogo de ferramentas relaciona as skills a recursos, efeitos e exemplos. A validação percorre documentação local e executa exemplos sintéticos da CLI. O [ensaio de estabilidade](docs/engenharia/estabilidade.md) distingue intermitência de falha persistente. A [matriz de recuperação](docs/engenharia/recuperacao.md) reúne dez condições de interrupção ou dados incompletos.
- O [piloto de mutação](evals/results/mutacao.md) compara a reação dos testes às mesmas alterações em dois arquivos. Os limites permanecem em calibração.

- A [central de verificações](docs/engenharia/controles.md) registra decisões por perfil em HTML escuro e JSON. Inclui alertas de manutenção, dependências sem uso, integridade de testes e testes de instalação do pacote. A CI do Linux mede a cobertura das mudanças.
- Os [geradores](docs/engenharia/geradores.md) criam rascunhos de skills, ferramentas, módulos e integrações e impedem a entrega de componentes incompletos.

- A retomada de lotes consegue reconciliar uma tentativa mesmo após esgotar o orçamento. O vínculo com o executor é gravado com a reserva. Se faltar a marca em uma sessão antiga, a tentativa fica interrompida para revisão manual. A evidência original permanece disponível e a ferramenta não repete a operação.
- Propostas rejeitadas passam a liberar a atribuição registrada. A refatoração dos módulos de análise e coordenação elimina as últimas exceções de tamanho, profundidade e complexidade.
- Corrigida a leitura de arquivos em pastas temporárias do Windows com nome curto. A verificação de escopo compara caminhos canônicos e continua recusando referências externas.

- O [mapa de dependências](docs/engenharia/mapa-dependencias.md) mostra consumidores e frequência de mudanças. A validação de arquitetura verifica também pastas internas e novas camadas. Contexto, inteligência e ferramentas deixam de exigir limites estruturais antigos.
- O [observatório](docs/engenharia/observatorio.md) permite consultar o perfil, os cenários de teste e as medições de cada skill em HTML escuro offline. A primeira avaliação de seleção usa 38 pedidos de desenvolvimento.
- Três skills internas tratam qualidade, arquitetura e avaliação de skills. O validador confere os contratos e os exemplos sintéticos das 19 skills.
- A integração exige os trabalhos de testes no Windows e no Ubuntu. Os módulos de cobertura, exploração e comparação tiveram responsabilidades separadas e testes de caracterização adicionados.

- O núcleo separa política, sessão, persistência e apresentação. A leitura de sessões rejeita registros inválidos e preserva o arquivo para diagnóstico. A análise interna de histórico continua aceitando missões sem URL ou instrução. Versões numéricas antigas são lidas como texto sem modificar a missão ou o relatório selado.
- A CLI, o navegador, os relatórios e o ciclo de reteste agora usam módulos específicos e contratos explícitos. Os caminhos públicos existentes continuam disponíveis.
- A integração verifica dependências entre camadas, duplicações, uso de tipos, documentação de funções públicas e crescimento de [complexidade e tamanho](docs/engenharia/qualidade.md).

- Código de produção, ferramentas, scripts, exemplo e testes migrados para TypeScript estrito. O comando `node src/cli.mjs` e a importação `qa-intelligence/regression` continuam disponíveis após `npm ci`.
- A auditoria de formulários ganhou testes unitários das regras. Novos testes de contrato verificam a CLI, a leitura de sessões anteriores e a entrada pública de regressão.
- O comando `npm run check` reúne tipos, lint de código e Markdown, formatação, validação das skills e testes. A integração contínua verifica esses requisitos nos PRs. Consulte os [padrões](docs/engenharia/padroes.md) e a [arquitetura](docs/engenharia/arquitetura.md).

- O fechamento da investigação passou a gerar guias de reprodução manual em HTML escuro. A alteração já estava na main em `2cad3ba` e chegou à develop pelo [PR 1](https://github.com/MarcosQuintino0/QA-inteligence/pull/1).
- A skill interna `qa-desenvolver` orienta branches de trabalho, testes, revisão e integração em develop. O proprietário decide cada publicação em main.
- A integração ganhou validação de skills, testes no GitHub Actions e verificação do PR e do SHA antes do merge.

## Referência anterior

A tag histórica `V0.0.1` permanece intacta. Consulte o histórico Git para mudanças anteriores ao início deste registro.
