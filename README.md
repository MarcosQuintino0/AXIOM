# QA Intelligence

[Painel de qualidade](docs/engenharia/observatorio.md) · Execute `npm run dashboard` e abra `artifacts/dashboard/index.html` para consultar as skills, a evolução, o mapa e as verificações locais.

**V0.0.1** na main · [Ciclo de investigação](docs/plataforma.md) · [Equipe e central de qualidade](docs/equipe.md)

O QA Intelligence investiga defeitos funcionais e regressões em aplicações locais autorizadas. A partir de um chamado, de uma alteração ou de exploração aberta, a IA do cliente propõe hipóteses e escolhe os testes. Node e Playwright executam os passos e guardam as evidências para revisão.

Por exemplo, ao cancelar uma reserva, o cliente consegue usar de novo todo o saldo liberado? O teste pode comparar o saldo exibido com a quantidade aceita no próximo pedido. Esse é o escopo da investigação funcional. Produção fica sempre fora dele. Testes de segurança são uma frente separada, limitada pelas [regras de engajamento](docs/seguranca/escopo.md).

| Quero | Por onde começar |
|---|---|
| Ver cobertura por módulo, tela, operação e teste | [Mapa de cobertura](docs/mapa-cobertura.md) |
| Preparar uma missão e restaurar os dados entre testes | [Guia do laboratório](docs/laboratorio.md) |
| Escolher o que testar e qual efeito verificar | [Categorias de defeitos funcionais](docs/defeitos-funcionais.md) |
| Testar a segurança em um alvo autorizado | [Regras de engajamento](docs/seguranca/escopo.md) e [laboratório Aurora](docs/seguranca/laboratorio.md) |
| Comparar versões da skill e interpretar os resultados | [Critérios de excelência](docs/criterios-excelencia.md) |
| Desenvolver o QA Intelligence ou criar uma skill | [qa-desenvolver](skills/qa-desenvolver/SKILL.md) e [fluxo de contribuição](CONTRIBUTING.md) |
| Avaliar decisões das skills | [Laboratório](docs/engenharia/laboratorio-skills.md), [orçamento](docs/engenharia/medicoes.md) e [três rodadas de mesa](evals/results/mesa-skills.md) |
| Consultar os comandos | [Referência da CLI](docs/engenharia/referencia-cli.md) e [catálogo de ferramentas](docs/engenharia/ferramentas.md) |
| Reproduzir falhas de infraestrutura | [Recuperação](docs/engenharia/recuperacao.md), [estabilidade](docs/engenharia/estabilidade.md) e [mutação](docs/engenharia/mutacao.md) |
| Localizar código, testes e regras para uma alteração | [Guia de manutenção por agentes](docs/engenharia/consolidacao.md) |
| Validar uma mudança | [Controles de qualidade](docs/engenharia/controles.md), [cobertura](docs/engenharia/cobertura.md) e [geradores](docs/engenharia/geradores.md) |
| Consultar o histórico de um produto | [Base local](docs/engenharia/conhecimento-produtos.md), [busca](docs/engenharia/consulta-hibrida.md) e [mapa](docs/engenharia/mapa-produto.md) |
| Verificar a origem de um relato | [Trilha de evidências](docs/engenharia/evidencia.md), [leitura independente](docs/engenharia/reproducao-guias.md) e [regressão visual](docs/engenharia/regressao-visual.md) |
| Localizar dependências e consumidores | [Mapa navegável](docs/engenharia/mapa-dependencias.md) |
| Ver evolução, perfis e testes das skills | [Painel offline](docs/engenharia/observatorio.md) e [programa de excelência](docs/planos-futuros/excelencia.md) com [balanço de resultados](docs/planos-futuros/balanco.md) |
| Avaliar uma skill ou interpretar as verificações do projeto | [qa-avaliar-skill](skills/qa-avaliar-skill/SKILL.md), [qa-qualidade](skills/qa-qualidade/SKILL.md) e [qa-arquitetura](skills/qa-arquitetura/SKILL.md) |
| Consultar entregas e prioridades | [Mudanças](CHANGELOG.md) e [roadmap](ROADMAP.md) |

## Permissões das skills

O frontend e o backend investigados são somente leitura. Use uma pasta de missão própria para os arquivos de QA. Reserve `.qa/` para registros e evidências e `qa-regressions/` para testes permanentes. Mantenha o diretório de memória e a central de relatórios fora dos fontes. Dados de teste podem mudar pelas interfaces autorizadas da aplicação.

A CLI usa o Git apenas para consultas locais. Investigar um produto não concede autorização para versioná-lo. Consulte os [limites por repositório](AGENTS.md).

Para impor o limite também fora da CLI, disponibilize os fontes ao investigador com permissões de leitura no sistema operacional e conceda escrita apenas na área de QA. Execute os serviços que precisam gravar estado em processos separados. As instruções das skills não controlam outros programas com acesso de escrita.

## Início rápido

O `npm ci` já compila o projeto. Em um checkout limpo, inclua as dependências de desenvolvimento para o build. Para distribuir apenas o runtime, use `npm pack` após a instalação e instale o pacote gerado no projeto de automação. Ao editar o código, execute `npm run build` antes de usar a CLI compilada. O comando `npm run check` reúne as verificações estáticas e os testes. Consulte os [padrões de engenharia](docs/engenharia/padroes.md), o [mapa da arquitetura](docs/engenharia/arquitetura.md) e os [controles de qualidade](docs/engenharia/qualidade.md).

Requer Node 24 e o Chromium correspondente à versão fixada no lockfile.

```powershell
npm ci
npx playwright install chromium --only-shell
npm test
node src/cli.mjs skill
```

Use uma pasta por investigação, fora do repositório. Copie [o exemplo](examples/mission.example.json) para essa pasta com o nome mission.json. Preencha a URL local, a missão, fontes e documentos relativos à pasta. Confirme a autorização do ambiente sintético antes de mudar authorized para true. Não inclua tokens no arquivo. A aplicação deve estar em execução.

```powershell
$pasta = 'C:\QA-sessoes\exemplo'
node src/cli.mjs --root $pasta orient
node src/cli.mjs --root $pasta context "termos de negócio" 6000
'{"steps":[{"action":"snapshot"}]}' | node src/cli.mjs --root $pasta run
node src/cli.mjs --root $pasta status
```

Para investigar com IA, abra o terminal na raiz do QA Intelligence e forneça a [skill](skills/qa-investigar/SKILL.md) e o comando da sessão ao agente. Adapte o pedido abaixo à pasta da missão.

> Use a skill em `skills/qa-investigar/SKILL.md` para investigar a missão funcional no laboratório local. Comece com `node src/cli.mjs --root C:\QA-sessoes\exemplo orient`. Use apenas os dados sintéticos e as interfaces autorizadas. Confira a regra, varie uma condição relevante e verifique o efeito. Feche o relatório com as evidências e as limitações.

A CLI funciona sem modelo embutido. O agente precisa do caminho da skill ou de uma instalação feita pelo operador. Em PowerShell 5, defina `$OutputEncoding = [Text.UTF8Encoding]::new($false)` para preservar acentos ao enviar JSON pela entrada padrão.

## Revisão

O comando close cria `.qa/report.html`, `.qa/report.json` e um [guia de reprodução em modo escuro](docs/guia-reproducao.md) por achado, como `.qa/F1.html`. A skill `qa-investigar` prepara os passos e a CLI devolve os caminhos em `guides`. Resultados, planos, logs, screenshots e traces ficam em subdiretórios E1, E2 etc. Os caminhos contêm dados privados da sessão. Não inclua a pasta .qa no controle de versão.

1. Use `handoff F1` em um relato fechado para gerar a passagem mínima para um revisor independente. Forneça somente esse texto e uma instância restaurada.
2. O operador registra o parecer com `review parecer.json`. Campos necessários são finding, reviewer, reproduction (referência à evidência), reason e verdict (confirmed, refuted ou inconclusive).
3. O comando `knowledge regra.json` exporta uma regra em JSON após confirmação registrada. Campos necessários são finding, rule, applies, source, version e expires (data futura ISO). O operador escolhe o material que entra em uma futura missão. Nunca compartilhe essa memória entre execuções cegas.

## Mais informações

### Capacidades em develop

| Objetivo | Comandos e documentação |
|---|---|
| Entender o sistema e estimar riscos | [graph, predict e diagnose](docs/inteligencia.md) |
| Planejar com especialistas e medir custos | [orient, pulse, team, digest e cost](docs/equipe.md) |
| Investigar por propriedades e reduzir falhas | [explore](docs/exploracao.md) |
| Comparar versões, dados, acessibilidade e pixels | [compare](docs/comparacao.md) |
| Reunir investigações e revisar estratégias | [center, learn e evaluate](docs/equipe.md) |

O comando `npm run example` (também disponível como `node examples/validated-cycle.mjs`) cria uma missão temporária e verifica o percurso entre um commit Git, uma cobrança incorreta, a comparação das versões, o reteste e a regressão permanente. O exemplo usa uma proposta determinística e dois servidores locais sintéticos.

### Referências

- [Planejamento, orçamento, painel e notas de versão](docs/plataforma.md)
- [Validação V4 e limites de generalização](docs/validacao-v4.md)
- [Mapa de fluxos e efeitos de uma ação](docs/fluxos.md)
- [Como escolher o próximo teste e verificar cada risco](docs/investigacao-adaptativa.md)
- [Validação V5 da investigação funcional cega](docs/validacao-v5.md)
- [Validação V6 e comparação de estratégias](docs/validacao-v6.md)
- [Validação V8, melhorias e resultados nos casos reservados](docs/validacao-v8.md)
- [Validação V9, descoberta de problemas e transferência entre sistemas](docs/validacao-v9.md)
- [Mapa de regras, combinações e revisão de evidências](docs/cobertura.md)
- [Validação V3 e 15 missões cegas](docs/validacao-v3.md)
- [Resultados das seis investigações cegas](docs/validacao-v2.md)
- [Análise de impacto](docs/impacto.md)
- [Chamados, reteste e automação permanente](docs/ciclo.md)

- [Resultados e limitações do piloto](docs/pilot.md)
- [Arquitetura e limites](docs/architecture.md)
- [Entrada e saída dos comandos](skills/qa-investigar/references/protocolo.md)
- [Linguagem dos experimentos](docs/experiments.md)
- [Git local, indexação e adaptador Zoho Sprints](docs/context.md)

Os laboratórios de QA funcional, os gabaritos, os dados de produto e as campanhas ficam em diretórios independentes. O [laboratório de segurança](docs/seguranca/laboratorio.md) fica no repositório, e o gabarito dele fica fora. Os testes deste repositório usam somente exemplos genéricos. Chamados e notas de versão ficam locais. A integração completa com o Zoho foi adiada.
