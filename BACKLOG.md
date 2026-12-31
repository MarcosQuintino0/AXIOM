# Backlog da plataforma

[Visão](VISION.md) · [Roadmap](ROADMAP.md) · [Banco de ideias](docs/planos-futuros/README.md)

## Próximas decisões

| Frente | Pergunta que falta responder | Evidência para decidir |
| --- | --- | --- |
| Automações | Qual tentativa gerou cada resultado e qual versão do produto foi testada? | Vínculo verificável entre suíte, execução, tentativa, job, artefato e caso. O SHA da suíte pode ser diferente da versão do produto. |
| Gestão | Quem assumiu a falha e o que mudou no reteste? | Um histórico local por produto, suíte e decisão que sobreviva à atualização do painel. |
| IA | Que trabalho a análise assistida ainda pode poupar? | Triagens comparáveis, tempo ativo, lacunas e erros. Antes de acionar o motor, exigir plano esperado independente, referências e rastros suficientes. |
| Zoho | A fila consegue levar a uma reprodução verificável? | Separar preparo e execução. Gravar provas versionadas e confirmar leitura após mudar rótulos, sem criar fatos para casos antigos. |
| Mapa e Acervo | Qual regra sem cobertura merece o próximo teste? | Risco, fonte autorizada, caso conhecido e decisão do QA. |
| Engenharia | Que dependências dificultam uma mudança pequena? | Ao tocar os consumidores, revisar contratos públicos entre módulos, o navegador compartilhado e a cobertura de scripts críticos. |

As hipóteses H01 a H08 e as pausas de pesquisa estão na [agenda de investigação](docs/engenharia/agenda-investigacao.md). Uma hipótese suspensa não bloqueia a manutenção do painel.
