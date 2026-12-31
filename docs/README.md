# Por onde começar na AXIOM

Leia a [visão da plataforma](../VISION.md) para entender o objetivo e o [roadmap](../ROADMAP.md) para distinguir planos de entregas. Escolha abaixo a tarefa e siga o guia da área.

| Quero… | O que existe | Limite atual e ponto de entrada |
| --- | --- | --- |
| Acompanhar suítes | O [painel local](axiom.md) mostra execuções de GitHub Actions e GitLab.com por produto. | Detalhes de jobs e JUnit dependem da leitura do GitHub. Um relatório pode não identificar a tentativa. Consulte `src/modules/axiom`. |
| Pedir diagnóstico de uma falha | O Mercado Demo permite explorar a experiência com dados sintéticos. | A demonstração não comprova diagnóstico automático de uma suíte externa. Ver [painel](axiom.md). |
| Investigar um chamado | A fila do [Zoho no painel](axiom.md) prepara contexto. O [perfil local](produto.md) orienta a missão e as verificações permitidas. | Exportar o contexto, executar e publicar são ações distintas. A entrada por produto fica em `src/cli/product`. |
| Rodar ou criar testes | As [skills](../README.md#mapa-de-funcionalidades) atendem regressão, planejamento e autoria. | A rota sugere etapas. A execução depende do pedido e do ambiente autorizado. Consulte também [automação de tela](automacao-tela.md). |
| Decidir o que falta testar | O [mapa de cobertura](axiom-mapa-cobertura.md) relaciona casos conhecidos. O [conhecimento local](engenharia/onboarding.md) reúne fontes por produto. | O percentual se refere ao conjunto mapeado. Valide a regra e a fonte antes de concluir. |
| Aprofundar uma análise | [Desempenho](performance/escopo.md) e [segurança](seguranca/escopo.md) têm missões próprias. | Cada área tem autorizações e limites específicos. |
| Evoluir a AXIOM | [Contribuição](../CONTRIBUTING.md), [padrões](engenharia/padroes.md), [qualidade](engenharia/qualidade.md) e [decisões](arquitetura/decisoes/README.md). | Siga as [instruções do projeto](../AGENTS.md). Para pesquisa de engenharia, consulte a [agenda de investigação](engenharia/agenda-investigacao.md). |

Ao retomar um PR, confira base, revisão avaliada, última evidência e pendência. Quando o comportamento mudar, atualize o guia da área e ajuste este índice se o limite de uso também mudar.
