# QA Intelligence

**V0.0.1** na main · [Ciclo de investigação](docs/plataforma.md) · [Equipe e central de qualidade](docs/equipe.md)

Plataforma modular de engenharia de qualidade. A primeira entrega investiga defeitos funcionais em uma aplicação local autorizada, a partir de um chamado, uma mudança ou uma tela. A IA do cliente interpreta a missão e escreve experimentos. Node e Playwright executam os passos, limitam o escopo e persistem os resultados.

## Início rápido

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
node src/cli.mjs --root $pasta brief
node src/cli.mjs --root $pasta context "termos de negócio" 6000
'{"steps":[{"action":"snapshot"}]}' | node src/cli.mjs --root $pasta run
node src/cli.mjs --root $pasta status
```

Para investigação com IA, dê ao agente a [skill](skills/qa-investigar/SKILL.md) e o comando da sessão. Exemplo de pedido para Codex ou Claude Code com o terminal na raiz do produto

> Use a skill em skills/qa-investigar/SKILL.md. Investigue a missão local de C:\QA-sessoes\exemplo. Use node src/cli.mjs --root C:\QA-sessoes\exemplo como comando base. Consulte brief, faça os experimentos, feche o relatório e descreva o que não foi possível verificar.

A CLI funciona sem modelo embutido. O agente precisa do caminho da skill ou de uma instalação feita pelo operador. Em PowerShell 5, defina `$OutputEncoding = [Text.UTF8Encoding]::new($false)` para preservar acentos ao enviar JSON pela entrada padrão.

## Revisão

O comando close cria .qa/report.html e .qa/report.json. Resultados, planos, logs, screenshots e traces ficam em subdiretórios E1, E2 etc. Os caminhos contêm dados privados da sessão. Não inclua a pasta .qa no controle de versão.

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

O comando `node examples/validated-cycle.mjs` cria uma missão temporária e verifica o percurso entre um commit Git, uma cobrança incorreta, a comparação das versões, o reteste e a regressão permanente. O exemplo usa uma proposta determinística e dois servidores locais sintéticos.

### Referências

- [Planejamento, orçamento, painel e notas de versão](docs/plataforma.md)
- [Validação V4 e limites de generalização](docs/validacao-v4.md)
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

O laboratório, gabaritos, dados de produto e campanhas ficam em diretórios independentes. Os testes deste repositório usam somente exemplos genéricos. Chamados e notas de versão ficam locais. A integração completa com o Zoho foi adiada.
