# Histórico da AXIOM

Até 25/12/2026 o projeto se chamava QA Intelligence. As entradas antigas conservam o nome da época.

## 0.1.0-dev.1 · Em desenvolvimento

- O [medidor do Knowledge Core](docs/engenharia/medicao-conhecimento.md) separa candidatas e provas entregues, verifica vínculos com a consulta e confere o saldo de duas entregas. Impacto MINOR ([ADR 0075](docs/arquitetura/decisoes/0075-etapas-conhecimento.md)).

- O [estudo do Knowledge Core](docs/engenharia/medicao-conhecimento.md) ganhou diagnóstico da prova recebida e agregação anônima de decisões, incluindo tentativas que atingem o orçamento. A busca operacional permanece a mesma. Impacto MINOR ([ADR 0074](docs/arquitetura/decisoes/0074-prova-entregue.md)).

- O [piloto do Knowledge Core](docs/engenharia/medicao-conhecimento.md) acrescenta definições, pareceres, variações de termos, medição de entrega e resposta compacta sob opção. A busca híbrida passa a rejeitar equivalências refutadas ou de autoridade incerta mesmo fora do piloto. Impacto MINOR ([ADR 0073](docs/arquitetura/decisoes/0073-piloto-conhecimento.md)).

- O [Knowledge Core](docs/engenharia/medicao-conhecimento.md) diferencia a contestação de um resumo da contestação da regra original. A consulta avisa mesmo quando o parecer não cabe. A expansão de exceções e a medição local são opcionais. Impacto MINOR pela interface adicional ([ADR 0072](docs/arquitetura/decisoes/0072-evolucao-conhecimento.md)).

- A [AXIOM](docs/axiom.md) passa a atender vários produtos, cadastrados pela tela e sem misturar dados. Lê GitHub Actions pelo GitHub CLI, com jobs, log e cada teste que falhou. Permite simular a chegada de um chamado, aprovar o plano e rodar os testes locais. Cada repositório pode ter commit e push travados. Minhas atividades virou Chamados, Investigações e Relatórios viraram Pareceres, e Agentes entrou em Conexões. Os endereços antigos continuam abrindo. Impacto MINOR compatível ([ADR 0071](docs/arquitetura/decisoes/0071-axiom-produtos.md)).

- Na performance, o diff passa a ignorar caches e saídas de compilação; o chamado de tela pode trazer também a mudança do servidor, com a ordem de publicação; o relatório apaga só o que ele escreveu; medida secundária sem confirmação não aparece como ganho ou perda; `substituidas` vale para tela e conjunto; `chamadas_esperadas` aceita `{id}`; a espera pelo backend aceita `api.saude_status` e diz o status recebido. Depois de revisão independente: o servidor só entra no chamado com medição conjunta comprovada, que pode ser a única prova; o teste de carga precisa estar completo e sem erros; partes que mudam sozinhas e parâmetros variáveis são ignorados só onde variam; `esqueleto-k6` pede a missão. Impacto PATCH sobre a análise ainda não publicada.

- A análise de performance passa a cobrir telas, com a skill [`qa-performance-tela`](skills/qa-performance-tela/SKILL.md) e a entrada [`qa-performance`](skills/qa-performance/SKILL.md) escolhendo API, tela ou os dois. Os comandos `medir-tela`, `comparar-tela`, `ponte` e `comparar-conjunto` medem a tela no navegador instalado, conferem o comportamento e comparam os dois lados juntos, só em ambiente local e com a mudança em cópia descartável. A missão ganha o bloco `frontend` e `achados.json`, `achados_de_tela` e `telas_inteiras`. As skills ficam fora dos pacotes portáteis. Impacto MINOR compatível ([ADR 0070](docs/arquitetura/decisoes/0070-tela-local.md)).

- A comparação de tela passa a incluir no diff os modelos de página e outras linguagens de web e servidor, e nomeia os arquivos que mudam fora dele. Uma queda que fica dentro da oscilação aparece com o tamanho, como não confirmada. A estabilidade ganha uma rodada quando as medições de um mesmo lado variam muito. Tela sem chamada de dados, observada pela ferramenta, dispensa `estados`. `conferir` responde o que usar em missão só de tela. Impacto PATCH sobre a análise de tela ainda não publicada.

- A skill [`qa-performance`](skills/qa-performance/SKILL.md) passa a ser uma entrada curta que escolhe o lado da análise; o método de API vai para [`qa-performance-api`](skills/qa-performance-api/SKILL.md), sem mudança de conteúdo nos comandos. As duas ficam fora dos pacotes portáteis. Impacto PATCH.

- O painel [AXIOM](docs/axiom.md) ganhou logo, tipografia, componentes e telas novas, em tema escuro e claro. O [design system](docs/design-system.md) define quando usar cada cor, tamanho e peça, e um teste compara o documento com os valores do código. Os dados de exemplo passam a ter seis automações, com uma sem leitura. Endereços, operações, perfil e histórico não mudam. Impacto MINOR compatível ([ADR 0069](docs/arquitetura/decisoes/0069-design-system.md)).

- O [chamado de performance](docs/performance/padrao-chamado.md) passa a ser um `.md` curto: resumo, resultado, solução e riscos. O PDF e o HTML saem. Cada risco traz uma conclusão com prova ou uma pergunta para o dev, e o relatório recusa "não foi medido" e tarefas do QA nesse lugar. Em `achados.json`, `reproduzir` e `criterios_de_aceite` deixam de existir, e `riscos` ganha `conclusao` e `pergunta`. O módulo ainda não teve versão publicada.

- [AXIOM](docs/axiom.md) reúne chamados do Zoho Sprints, pipelines de vários projetos GitLab.com, verificações HTTP em laboratório local e histórico por produto. Agentes de CLI são opcionais. Impacto MINOR ([ADR 0068](docs/arquitetura/decisoes/0068-axiom.md)).

- O [módulo de performance](docs/performance/modulo.md) adiciona o comando `qa performance` e a skill `qa-performance`: testes k6 em português, diagnóstico, antes e depois em cópia descartável, painel com visão geral, análise e prints com o tempo circulado, e chamado para o dev. O original continua somente leitura e a carga fica em ambiente local autorizado. A skill fica fora dos pacotes portáteis. Impacto MINOR pela interface opcional ([ADR 0067](docs/arquitetura/decisoes/0067-copia-descartavel.md)).

- A [automação de APIs](docs/automacao-rodadas-interfaces.md) propõe casos por campo e combina pares com condições críticas explícitas. A descoberta considera prefixos literais de Spring e FastAPI. O mapa distingue candidatos e decisões de acesso. A revisão pode vincular arquivos e comparações à execução. Novas opções comparam custos por etapa e executor, ligam a ficha ao plano e permitem conferir um [piloto de portabilidade](docs/automacao-portabilidade.md). Impacto MINOR compatível ([ADR 0066](docs/arquitetura/decisoes/0066-plano-api.md)).

- O [mapa de cobertura de APIs](docs/automacao-mapa-api.md) ganhou temas claro e escuro, uma visão por módulo e revisões de requisitos sem comprovação. A página continua offline e preserva o formato JSON, os critérios de prova e a cobertura oficial. Impacto MINOR compatível ([ADR 0064](docs/arquitetura/decisoes/0064-manutencao-suite-api.md)).

- A [manutenção de APIs](docs/automacao-manutencao.md) passa a comparar provas críticas e identidades dinâmicas, listar comparações, sugerir riscos e exibir lacunas por operação. Há fichas por tarefa, análise de possíveis repetições, [comparação de perfis de execução](docs/automacao-benchmark.md) e [intercâmbio revisável com a base de conhecimento](docs/automacao-intercambio.md). Mapas com lacunas abertas podem passar de `complete` para `review`. Os comandos são opcionais. Nenhum altera a suíte ou aprova uma entrega. Impacto MINOR compatível ([ADR 0065](docs/arquitetura/decisoes/0065-evidencia-automacao.md)).

- O [mapa e a manutenção da automação de API](docs/automacao-manutencao.md) chegam em `qa automation maintenance`. `proofs` [compara as provas com a versão anterior](docs/automacao-provas.md) e bloqueia perda sem aprovação. `impact` [ordena a manutenção após uma mudança](docs/automacao-impacto.md) de contrato, regra ou arquivo. `efficacy` [confere contrastes e transições](docs/automacao-eficacia.md). `map` [gera um JSON e uma página offline](docs/automacao-mapa-api.md) por operação. `qa automation standards size` [orienta sobre o tamanho de specs e apoios](docs/automacao-tamanho.md) sem bloquear. A manutenção recusa requisitos ambíguos e evidências de escopos distintos. A captura rejeita números que perderiam precisão ao ler o JSON. Os novos comandos são opcionais e não concedem cobertura oficial. Os relatórios não concedem aceite. Impacto MINOR compatível ([ADR 0064](docs/arquitetura/decisoes/0064-manutencao-suite-api.md)).

- [Contratos da V3 de automação](docs/automacao-v3.md), todos opcionais. `qa automation oracle` [confere a origem dos esperados](docs/automacao-esperados.md), o parecer do revisor e o enfraquecimento desde a versão anterior, e pode ser somado aos gates com `--oracle`. `qa automation risk` [seleciona famílias de teste por característica e risco](docs/automacao-risco.md) e gera combinações de pares. `standards check` reconhece casos parametrizados com título literal e aponta variações agrupadas e estado compartilhado. O [catálogo de regras](docs/automacao-regras.md) aceita `schema: 2`, com referências tipadas e cobertura em página própria. `project create` aceita `--layout v3` em suítes de API. Suítes, manifestos e gates existentes mantêm o comportamento. O selo confere integridade e não autentica quem aprovou. Impacto MINOR compatível ([ADR 0063](docs/arquitetura/decisoes/0063-esperados-independentes.md)).

- O [catálogo de regras](docs/automacao-regras.md) em `qa automation rules render` e `qa automation rules check` gera a matriz de regras e casos da suíte e aponta citações erradas ou códigos sem caso. O comando não grava arquivos. Suítes de API novas são criadas em português, com `src/clientes/`, `src/suporte/` e, em `--with-data`, os [apoios de autoria](docs/automacao-api-autoria.md). `qa automation standards check` reconhece a fixture local da suíte e aponta documentos de trabalho deixados nela. Casos Cypress declarados só com título ficam pendentes no catálogo e são sinalizados na revisão de padrões. Suítes existentes e de tela mantêm pastas e formato. Impacto MINOR compatível ([ADR 0062](docs/arquitetura/decisoes/0062-suites-api-portugues.md)).

- [Parecer de promoção em observação](docs/automacao.md#parecer-de-promoção-em-observação) em `qa automation promotion` para suítes geradas, com o campo opcional `proof` no plano original. A [ficha de autoria](docs/automacao-api-fluxo.md#ficha-de-autoria-para-c) em `qa automation api brief` reúne os casos aprovados. Os gates e os códigos de saída não mudam. Uma versão anterior da CLI recusa `proof`. Impacto MINOR compatível ([ADR 0061](docs/arquitetura/decisoes/0061-promocao-observada.md)).

- [Leitura conjunta de documentos](docs/cliente-investigacao.md#ler-documentos-curtos-em-conjunto) no MCP de investigação. O campo opcional `also` reúne até seis fontes curtas autorizadas em uma chamada a `read`. Impacto MINOR compatível.

- [Cliente de investigação](docs/cliente-investigacao.md) com MCP local em `qa assist --stdio` e relatório por missão em `qa tool-usage`. Consultas usam o mesmo processo. A execução exige planos declarados. Impacto MINOR pela interface opcional e pelos metadados aditivos nos eventos.

- [Pedidos sequenciais](docs/investigation-intelligence.md#pedidos-sequenciais) em `qa sources --stdin` e `qa experiments --stdin` reutilizam o processo da missão para consultar fontes ou executar roteiros. Cada execução conserva um navegador novo. Impacto MINOR por adição opcional.

- [Comparação entre passos](docs/investigation-intelligence.md) em `qa evidence E1 delta:1:3` localiza diferenças de valores na mesma execução. A consulta por relevância pode indicar a linha de continuação quando sobra espaço. Impacto MINOR. O terceiro argumento `delta` e o prefixo `delta:` ficam reservados.

- A [busca literal sequencial](docs/investigation-intelligence.md#vários-lotes-na-mesma-missão) recebe listas por linha em `qa context --batch --stdin`. Os módulos passam a carregar sob demanda e as leituras locais preservam a ordem com até oito fontes em paralelo. Impacto MINOR. A [entrada por produto](docs/produto.md) reconhece pedidos diretos de procurar regressões, sem conceder execução.

- O [placar de valor da investigação](docs/engenharia/valor-investigacao.md) compara descoberta e dez entregas, incluindo custos técnicos, trabalho humano e perdas críticas. Comando interno de engenharia sem alteração da investigação padrão.

- [Busca em lote](docs/investigation-intelligence.md) em `qa context --batch termos.json` retorna linhas numeradas e avisa quando a leitura é parcial. Capacidade opcional de impacto MINOR. O primeiro argumento exato `--batch` passa a ser reservado. Para pesquisar esse texto, inclua-o na lista de termos.

- A [consulta de continuidade](docs/continuidade-investigacao.md) relaciona pistas autorizadas aos caminhos de um plano existente. O comando local separa referências para conferência de chaves que exigem nova investigação. A abertura padrão permanece igual.

- A engenharia confere [recebimento e histórico por produto](docs/engenharia/recepcao.md) sem mudar a distribuição ou a versão.

- O [painel Órbita](docs/engenharia/observatorio.md) reúne metas, evidências de laboratório e custos no HTML offline de engenharia. Versão e pacote de uso mantidos.

- A engenharia permite [conferir entrada e efeitos tardios](docs/engenharia/diagnostico-funcional.md) sem alterar o perfil de uso ou a versão.

- A engenharia ganhou [busca local, conferência de contexto e controle de ações](docs/engenharia/retomada-3-1.md). Versão e instalação de uso mantidas.

- A engenharia pode [restaurar exemplos sintéticos e conferir séries](docs/engenharia/fase-3-1.md) antes de comparar consumo. Versão e perfil de uso mantidos.

- A [avaliação aberta de investigação](docs/engenharia/fase-3.md) separa escolha, interpretação e custo de retomada. Documentação de engenharia. Perfil de uso e versão mantidos.

- A engenharia pode [conferir eventos por turno](docs/engenharia/eventos.md) sem alterar o histórico ou o pacote operacional. Versão mantida.

- A engenharia pode [verificar o ambiente](docs/engenharia/prontidao.md) e suspender sondagens equivalentes antes de uma campanha. Sem alteração no pacote operacional ou na versão.

- O [observatório de missões](docs/engenharia/avaliadores.md) aceita referência explícita e exibe tentativas por área. A engenharia pode conferir lotes antes da pontuação. Mudança interna, versão mantida.

- O [estudo de coordenação](docs/engenharia/fase-2-2.md) mantém a entrada instalada e registra um resultado negativo (documentação, versão mantida).

- A [decisão da Fase 2.1](docs/engenharia/fase-2-1.md) preserva o roteamento e registra perdas da candidata (documentação, versão mantida).

- A [detecção demonstrada](docs/deteccao-demonstrada.md) vincula tentativas e artefatos em uso experimental (experimento interno, versão mantida).

- A [prova de efeito](docs/prova-efeito.md) registra observações e lacunas em uso experimental (experimento interno, versão mantida).

- A [memória opcional](docs/memoria-local.md) mantém regras restauradas pendentes até reconciliação independente (experimento interno, versão mantida).

- O [exercício de extensão](docs/engenharia/extensao.md) confere a entrada temporária e a reversão do índice sem alterar o coordenador (teste interno, versão mantida).

- O [histórico de missões](docs/engenharia/medicao-operacional.md) compara tentativas compatíveis e custo por conclusão comprovada (MINOR).

- Os [perfis](docs/perfis.md) de uso e engenharia têm fontes separadas e conservam os caminhos públicos (MINOR).

- As [consultas locais](docs/consulta-local.md) oferecem rastreio opcional de fontes e disponibilidade (MINOR).

- O [guia de extensão](docs/engenharia/extensao.md) e o índice gerado conferem declarações dos módulos na engenharia. Mudança de engenharia, versão mantida.

- As [consultas locais explícitas](docs/consulta-local.md) expõem evidências e importação de Sprints sem alterar a interpretação do pedido. Mudança compatível (MINOR).

- [A importação local de Sprints e Playwright conserva revisões e tentativas](docs/adaptadores-locais.md). Mudança compatível (MINOR).

- As [recomendações por evento e o simulador local](docs/eventos.md) não iniciam ações reais. Mudança compatível (MINOR).

- O [ciclo de cobertura](docs/ciclo-cobertura.md) compara provas de persistência entre versões e reavalia provas retiradas. Mudança compatível (MINOR).

- O [importador local de tentativas](docs/tentativas-ci.md) preserva falhas e repetições para o Forensics. Mudança compatível (MINOR).

- O [adaptador de chamados locais](docs/chamados-locais.md) preserva revisões e divergências sem substituir regras confirmadas. Mudança compatível (MINOR).

- A [entrada por produto](docs/produto.md) descreve capacidades e recupera o estado da missão sem iniciar testes. Mudança compatível (MINOR).

- Os [perfis portáteis](docs/perfis.md) separam uso funcional e engenharia sem copiar permissões de publicação. Mudança compatível (MINOR).

- O [perfil de produto](docs/produto.md) prepara o fluxo de skills, consulta o acervo local e permite registrar um recibo por missão encerrada. A extensão é opcional e compatível (MINOR).

- O catálogo agora identifica as consultas ao mapa de produto e à base local usadas no planejamento, na investigação e na automação. A coordenação e os leitores de planos conferem o risco na origem. A automação repassa o critério citado e sua revisão sem ampliar o acesso.

- O [resumo de engenharia](docs/engenharia/feedback.md#separar-consulta-local-e-resumo) grava a situação e a contagem de observações em `lessons.json`. Leitores da antiga lista precisam migrar para o objeto de resumo.

- A [revisão de achados](docs/ciclo.md#recuperar-uma-sessão-revisada) detecta a restauração isolada de um histórico anterior e suspende o crédito das decisões que perderam validade.

- A [contagem usada no custo](docs/inteligencia.md) retira o crédito dos achados cujas provas citadas estão ausentes ou alteradas.

- O [ciclo de revisão](docs/ciclo.md) permite conferir a sessão, a decisão e as provas fornecidas pelo integrador. O planejamento e o diagnóstico explicitam previsões sustentadas e limites temporais.

- A [consulta de critérios](docs/indice-criterios.md) oferece leitura direta opcional em um catálogo explicitamente autorizado quando o índice está ausente.

- A [avaliação das skills](docs/engenharia/decisoes-skills.md) confere se os acertos, a variação e as perdas críticas sustentam a conclusão.

- O [reteste com observador](docs/efeito-reteste.md) pode exigir uma leitura independente do efeito antes de conceder crédito a uma correção.

- A [suíte de regressão](docs/ciclo.md) mostra o que ficou fora da seleção e distingue falhas de preparação de divergências na comparação final.

- A [biblioteca e o mapa](docs/inteligencia.md) deixam de reutilizar regras quando as provas citadas ou o parecer original mudam.

- A [automação de regressões](docs/ciclo.md#quando-a-preparação-precisa-ser-conferida-de-novo) confere as condições anteriores à falha, inclusive depois de recarregar a página.

- A [equipe](docs/equipe.md#quando-uma-tarefa-precisa-esperar) pode exigir uma prova anterior para reservar uma tarefa e conferir essa prova novamente antes de executar o plano.

- O planejamento preserva justificativas mais longas e sinaliza campos acima do [limite do registro](docs/risco-planejado.md#conferir-o-texto-registrado).

- O planejamento explicita quais resultados a regra permite prever e quando conferir novamente sua aplicação. As orientações distinguem [redação de notas, preparação da versão e publicação](evals/results/limites-20261217.md).

- O [mapa de cobertura](docs/mapa-cobertura.md) verifica a camada em que a sessão observou cada valor. Um teste de API já não comprova a tela por engano.

- O [ensaio de recuperação](docs/engenharia/conhecimento-produtos.md#ensaiar-a-recuperação-de-uma-cópia) compara uma cópia privada com a base atual sob as permissões vigentes, sem substituir dados.

- Automação, regressão e notas de entrega conferem os [passos e os resultados do reteste](docs/ciclo.md#compartilhar-a-decisão-entre-missões) antes de reutilizar uma correção. Uma tentativa sem prova suficiente continua no histórico.

- O mapa solicita a organização da entrega quando esse identificador falta. A [consulta ao índice](docs/indice-criterios.md) recusa a operação antes de ler catálogos e concessões.

- O supervisor pode compartilhar o [resumo de limpeza](docs/automacao-api-dados.md#compartilhar-o-resultado-da-limpeza) durante o prazo autorizado sem divulgar identificadores ou referências privadas.

- O [índice privado experimental de critérios](docs/indice-criterios.md) localiza a origem entre catálogos da mesma entrega e verifica a prova quando o operador consulta.

- A skill de revisão agora descreve os [campos de texto do parecer](evals/results/parecer-20261217.md) exigidos pela ferramenta.

- O [vínculo de risco planejado](docs/risco-planejado.md) permite compartilhar uma referência entre missões assistidas de uma entrega, com prévia e recibo.

- A [consulta por critério](docs/mapa-cobertura.md) reúne a decisão do acervo e a prova de sessão de uma entrega, sem gerar um novo relatório.

- A [execução da suíte integral](docs/engenharia/feedback.md) inclui o comando `npm run test:parallel`. A CI usa dois processos para os arquivos revisados no Linux, preserva os testes em série no Windows, distribui análise estática e testes em máquinas independentes e exige os cinco resultados para integrar.

- O [ciclo de engenharia](docs/engenharia/feedback.md) permite consultar aprendizados com fonte, medir execuções pareadas, rodar uma amostra paralela e observar impacto antes da suíte integral.

- O [fechamento de tarefas](docs/governanca/branches.md#limpeza-no-fechamento) inclui remover a cópia temporária após confirmar a entrega, preservar dados locais e conferir o inventário final.

- A [governança de entregas](docs/governanca/branches.md) explicita a autonomia de Git no QA Intelligence. `npm run entrega` identifica a revisão, lista trabalho local e confere a presença do commit integrado na develop. Os [ADRs](docs/arquitetura/decisoes/README.md) registram escolhas duradouras com o próprio PR.
- A [versão](docs/governanca/versionamento.md) abre o ciclo 0.1.0 pelas novas capacidades. A tag histórica permanece intacta. O conjunto ainda não foi publicado como 0.1.0.

- O [fechamento dos worktrees](docs/governanca/branches.md#fechamento-dos-worktrees) exige conferir o que chegou à develop e registrar entregas pendentes antes de limpar branches.

- O [experimento de cenários](docs/engenharia/cenarios.md) recomenda comparações com uma variável alterada, separa regras em conflito e inclui um laboratório local de devoluções.

- O [piloto de cadastro](docs/engenharia/onboarding.md) inclui a skill qa-onboarding, prévia sem gravação, aplicação vinculada à revisão e seleção de contexto para planejar e investigar.

- O [guia de testes de API](docs/automacao-api.md#o-que-dispara-cada-efeito-e-quando-ele-fica-visível) orienta a separar a permissão para testar, o efeito de um reenvio e o prazo de cada verificação.

- O diário de [automação de API](docs/automacao-api.md#quando-a-revisão-troca-os-dados-do-caso) aponta mudanças de condição entre propostas e revisões do plano para conferência antes da autoria.

- O toolkit API 1.4.0 acrescenta a fase `runner` à captura de autoria direta. `--with-data` instala 1.4.1 em novos projetos API. O diário impede duas reservas da mesma tentativa canônica por trabalhadores diferentes. O planejamento rejeita a mesma fonte relativa usada como regra e medição mesmo com caminhos equivalentes. A [atualização por ensaio](docs/automacao-atualizar.md) reconhece os manifestos oficiais 1.3.0 e permite restaurá-los pela reversão da promoção.

- O adaptador SQLite do exemplo de QA verifica a propriedade do pedido antes de iniciar o descarte do item. Duplicidade de referência mantém a limpeza pendente e indica ambiguidade. A confirmação transacional continua obrigatória.

- A geração e o vínculo revisado de API preservam o valor literal `null` aprovado para um campo presente, inclusive na releitura. Campo ausente continua diferente de nulo. [Geração de specs](docs/automacao-projeto.md#gerar-uma-spec)
- A [automação de API](docs/automacao-api.md) cruza inventário e mapa, confere ciclos de autoria e revisão e calcula 51 indicadores por amostra. Projetos de API podem incluir o ciclo de massa 1.3.0 e exigir recibos de limpeza no gate.
- O [módulo de segurança](docs/seguranca/modulo.md) adiciona o comando `qa seguranca`, o mapa determinístico da superfície, scanners em contêineres com triagem, o relatório HTML para leigos e as skills `qa-seguranca`, `qa-seguranca-codigo` e `qa-seguranca-relatorio`.
- O [gate de automação](docs/automacao.md#conferir-o-plano-anterior-à-geração) aceita `--plan` para comparar o escopo com os critérios e tentativas definidos antes da geração. Testes ausentes também impedem a aprovação.
- A [prova de gravação](docs/automacao-projeto.md#confirmar-o-estado-inicial-sem-perder-a-releitura) pode reservar a releitura antes de conhecer o valor inicial. A confirmação mantém o tipo do dado e exige parecer independente.

- A [qa-automatizar](skills/qa-automatizar/SKILL.md) orienta a distinguir uma política geral de um dado da operação e de um estado a preparar. Antes de pedir uma confirmação conjunta, confere se uma resposta negativa deixaria claro qual condição falta.

- A [qa-automatizar](skills/qa-automatizar/SKILL.md) verifica se uma resposta literal basta para resolver o pedido. Quando duas condições independentes mudam o efeito, orienta a perguntar pelas duas na mesma consulta.

- A [retomada de perguntas](docs/automacao.md#conferir-o-que-falta-responder) distingue perguntas ausentes ou vazias, categorias fora do pedido e respostas em rascunho. A CLI confere categorias e vínculos. O QA verifica se a resposta resolve cada condição.

- A [correção de um cálculo no aceite](docs/automacao-projeto.md#corrigir-um-erro-de-cálculo-no-aceite) preserva o parecer original e exige uma segunda leitura independente e a correção justificada pelo primeiro revisor antes de conferir a medição.

- O catálogo da qa-automatizar avalia separadamente pedidos preventivos e regressões de achados. O laboratório seleciona o formato da resposta conforme o tipo de pedido e rejeita trocas entre esses fluxos.

- A [retomada de um pedido](docs/automacao.md#medição-recebida-depois-da-pergunta) preserva uma medição recebida depois da pergunta. O parecer fica vinculado à nova evidência e uma divergência em qualquer leitura exige investigação.

- O [diagnóstico de API](docs/automacao-diagnostico.md#quando-o-tipo-do-campo-muda) registra quando a comparação final falha porque o servidor devolveu um objeto ou uma lista no lugar do valor escalar. O novo coletor mantém apenas o tipo no rastro.

- Testes novos de tela distinguem o resultado visível de cópias ocultas em layouts responsivos. A retomada de uma pergunta sobre dados ou pré-condições exige uma regra original aprovada e preserva a caixa das âncoras de arquivo. A [auditoria](docs/automacao-auditoria.md) bloqueia campos repetidos no plano e no comprovante.

- A geração de testes com [valor derivado](docs/automacao-projeto.md#conferir-também-o-exemplo-aprovado) exige uma suíte com aceite e controle. Uma regra incompleta pode ser retomada com resposta e parecer vinculados. O mapa permite registrar pares inconclusivos sem promover sua cobertura. O contraste em API verifica a identidade observada nas leituras do registro.

- As novas specs de Cypress e Playwright leem o texto renderizado e exigem mudança após o clique final. Na API, a opção [entity](docs/automacao.md#conferir-de-quem-é-o-resultado) permite confirmar o registro antes de comparar o valor. A criação com [manifesto de entrega](docs/automacao-projeto.md#preparar-a-medição) fixa também a organização e o ambiente. A geração rejeita campos JSON duplicados e pede esclarecimento para referências locais circulares reconhecidas.

- As novas specs de tela em Playwright registram [onde a comparação parou](docs/automacao-diagnostico.md#localizar-uma-interrupção-no-playwright) quando a captura e o erro nativo confirmam a etapa. O QA Forensics pode distinguir preparo, visibilidade e leitura sem atribuir uma causa que o teste não observou. O coletor deixa de aproveitar o texto anterior quando a leitura seguinte termina pendente.

- A [releitura em API](docs/automacao-projeto.md#comprovar-gravação-por-releitura) compara o estado anterior e o estado retornado por uma nova consulta ao mesmo registro. A geração exige revisão e controle com as duas observações em ordem.

- A [automação preventiva](docs/automacao.md) avalia o pedido antes de gerar testes. Agora é possível retomar uma pergunta sobre a regra, conferir o parecer independente e exigir nova medição antes de escrever uma spec. O fluxo de regressão confirmada continua disponível. O novo comando `automation` também reúne projetos, ferramentas locais, diagnósticos e revisão da entrega.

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
