# Planos futuros · banco de ideias

O QA Intelligence deve conseguir atender produtos diferentes, acumular conhecimento confiável sobre cada um e oferecer ferramentas reutilizáveis a qualquer skill. A pergunta que liga essas ideias é simples. **Que informação ou capacidade permitiria ao agente tomar uma decisão melhor?**

Esta pasta registra a conversa de 13/12/2026. As propostas originais ficaram abertas até a priorização posterior. O registro abaixo identifica o escopo autorizado. Os nomes ilustram ideias. O [roadmap vigente](../../ROADMAP.md) e as [regras do projeto](../../AGENTS.md) permanecem como estão.

## Programa de melhoria aprovado em 14/12/2026

O [registro de excelência](excelencia.md) detalha os controles, o painel histórico, as novas skills e as entregas autorizadas. O [balanço das entregas](balanco.md) reúne os números, limitações e formas de conferir os resultados. As demais propostas permanecem como referência.

## Onde encontrar cada ideia

| Quero lembrar | Onde ler |
|---|---|
| Como vários produtos poderiam usar a mesma plataforma | [Arquitetura e separação dos produtos](arquitetura.md) |
| O que o agente poderia aprender de código, documentos, chamados, releases e testes | [Base de conhecimento](conhecimento.md) |
| Quais capacidades poderiam ser criadas ou aproveitadas de ferramentas prontas | [Ferramentas compartilhadas](ferramentas-compartilhadas.md) |
| As 16 skills de origem, as três de manutenção, novas ideias e a proposta descartada | [Skills e responsabilidades](skills.md) |
| O que receberíamos ao pedir uma avaliação completa de uma tarefa | [Auditoria e relatórios](auditoria.md) |
| Como distinguir uma ideia útil de mais custo ou complexidade | [Aprendizado e laboratório](aprendizado.md) |

## Entregas do programa de 14/12/2026

- [x] [Painel das 19 skills](../engenharia/observatorio.md) com testes, versões, medições e [laboratório](../engenharia/laboratorio-skills.md).
- [x] [Controles de engenharia](../engenharia/controles.md), [mapa de dependências](../engenharia/mapa-dependencias.md) e [evidências](../engenharia/evidencia.md).
- [x] [Conhecimento local por produto](../engenharia/conhecimento-produtos.md), [recuperação](../engenharia/consulta-hibrida.md) e [parecer](../engenharia/parecer-conhecimento.md).

## O que já existia antes do programa

Referência consultada em `develop` no commit `42a8dbe`. As marcações valem para o recorte descrito. A existência de uma peça não significa que a ideia mais ampla foi entregue.

- [x] [Contexto de missão](../context.md) com fontes declaradas, Git e consulta opcional de um chamado Zoho.
- [x] [Índice local, grafo e histórico](../inteligencia.md) com identificação do projeto e versão.
- [x] [Exploração de combinações](../exploracao.md), [cobertura de regras](../cobertura.md) e [comparação de versões](../comparacao.md).
- [x] [Guias visuais escuros](../guia-reproducao.md) por achado, integrados pelo [PR 1](https://github.com/MarcosQuintino0/QA-inteligence/pull/1).
- [x] [Revisão, reteste e regressão](../ciclo.md) com evidências da execução.
- [x] [Desenvolvimento por PR](../../CONTRIBUTING.md) e validações no GitHub integrados pelo [PR 2](https://github.com/MarcosQuintino0/QA-inteligence/pull/2).

## Como ler as marcações

As caixas abertas nas páginas temáticas identificam ideias, inclusive as que aproveitam algo existente. Para acompanhar uma entrega futura, preserve a descrição original e marque somente a parte efetivamente validada e integrada na `develop`, com o PR ou a evidência correspondente. Uma publicação na `main` pode receber um vínculo separado. Uma ideia descartada mantém o motivo registrado.

Os cenários de exemplo nas propostas são fictícios. O balanço aponta as medições observadas com dados sintéticos. Os identificadores servem para referência e não indicam ordem de execução.
