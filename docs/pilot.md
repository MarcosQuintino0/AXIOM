# Piloto local de investigação funcional • 12 de dezembro de 2026

A investigação encontrou seis defeitos distintos em dois sistemas. O comparativo direto ainda não demonstrou ganho da skill sobre o mesmo executor com um bom prompt. Neste piloto o maior limite técnico foi repetir jornadas de navegador sem erros de sincronização, seleção e referência aos dados.

## Desenho

Os investigadores eram sessões novas de GPT-6.2 Sol em esforço high, sem histórico herdado. Cada sessão recebeu somente um caminho opaco, uma interface de comandos e uma missão. O operador guardou o gabarito em uma pasta privada separada. O cliente do investigador não expõe gabarito, identificação do caso ou acesso a decisões anteriores. A análise dos comandos não sinalizou acesso ao material reservado. O host Windows compartilhado tinha permissões amplas. Este processo não comprova isolamento de sistema operacional nem elimina eventual conhecimento prévio de projetos públicos pelo modelo.

Uma aplicação empresarial sintética e duas versões reais de um projeto aberto ofereceram pares defeituoso/corrigido. Todos os pares foram verificados antes das campanhas. Cada rodada abaixo teve duas oportunidades de detecção e dois controles. O orçamento padrão era 14 experimentos, 220 ações e 18 minutos a partir da sessão CLI. Os pedidos curtos sugeriam até seis experimentos, sem mudar o teto. O avaliador comparou as evidências após fechar os relatos. A classificação foi assistida por IA. Não houve auditoria de um QA humano.

| Grupo | Acertos | Alertas falsos | Erros técnicos / planos | Tokens totais | Duração somada |
|---|---:|---:|---:|---:|---:|
| Prompt sem skill, mesmas ferramentas | 2/2 | 1 | 0/22 | 1.975.716 | 518 s |
| Skill inicial, tarefas idênticas | 2/2 | 1 | 0/28 | 2.369.736 | 620 s |
| Skill revisada, duas novas famílias sintéticas | 2/2 | 0 | 4/26 | 1.880.603 | 553 s |
| Skill revisada, duas famílias históricas | 2/2 | 0 | 18/47 | 3.282.851 | 1.044 s |
| Skill revisada, pedidos curtos nas famílias iniciais | 2/2 | 0 | 4/25 | 2.425.008 | 657 s |

O comparativo direto usa o mesmo modelo, executor, contrato de saída e informações. A primeira skill gastou 19,9% mais tokens e cerca de 19,6% mais tempo somado. A primeira evolução trouxe leitura por célula, saída compacta e separação entre dados preexistentes e efeitos novos. Além da skill, mudaram ferramentas, tarefas e prompts nas rodadas posteriores. Não é possível atribuir a melhora a um único fator. As famílias repetidas não contam como inéditas.

### O que os números medem

- Em 16 sessões com skill, oito de oito oportunidades foram detectadas, com um alarme em oito controles. Precisão de 8/9 (88,9%) e F1 de 94,1%. O mesmo alerta apareceu na referência. Os registros iniciais estavam incompletos, mas a operação efetuada pela aplicação funcionou. Classificamos conservadoramente o alerta de massa como falso positivo de produto.
- A revisão da skill, sozinha, teve seis acertos em seis oportunidades e seis controles sem alarme. Quatro das seis famílias eram inéditas para a campanha nessa etapa. A amostra é pequena. As missões de chamado continham critérios de aceite que orientavam a investigação.
- As 16 sessões consumiram 9.958.198 tokens. Entrada de 9.861.878, dos quais 9.410.432 em cache, e saída de 96.320. A duração somada foi 47 min 54 s, incluindo chamadas ao modelo. O executor consumiu 442 segundos e registrou 26 erros técnicos em 126 experimentos. Asserções que detectaram divergências não entram como erros técnicos.
- O total das 20 sessões pontuadas foi 11.933.914 tokens. Um ensaio aberto em um CRM adicional consumiu 510.671 tokens, com nove experimentos e duas falhas técnicas. A soma das 21 investigações é 12.444.585 tokens. Tempo de engenharia, revisão e coordenação são medidos à parte. Não foram atribuídos preços de API nem esforço humano estimado.
- Os efeitos das oito detecções da skill foram verificados com instalações novas. Essa métrica considera o comportamento observado. Um teste comparou texto concatenado indevidamente. Outro precisou de preparação anterior e produziu falhas diferentes em cada lado. Um terceiro usou identificadores efêmeros e exigiu um plano suplementar baseado no conteúdo. O relatório original permanece selado. Nenhum desses reparos conta como sucesso da asserção original.
- O revisor independente recebeu apenas sete recortes de achados com skill, sem gabarito. Classificou seis como acionáveis e a inconsistência histórica como incerta. Essa revisão avaliou a clareza e não executou os testes. A entrega ao revisor foi aprimorada depois das campanhas, com vínculo à sessão, preparo e referências de evidência.

## Portabilidade e próximos critérios

A sessão de CRM sem gabarito verificou cadastro, persistência, conversão e edição. Não há denominador para calcular recall. Permaneceu uma dúvida sobre repetição da conversão. Não houve achado confirmado. A preparação do ambiente exigiu reduzir concorrência devido à memória livre e trocar a checagem de disponibilidade por uma consulta de saúde.

Antes de usar em uma equipe, repetir a comparação em tarefas inéditas de diferentes produtos, com regras menos explícitas, versões congeladas e um limite de custo pré-definido. Separar a eficiência do executor do custo do agente, medir a revisão humana e verificar o acesso corporativo com dados sintéticos. Um fluxo que não pôde ser executado deve permanecer inconclusivo.

O código de investigação foi congelado em 74c1203 e 3f65da1 para as duas etapas. A revisão posterior de apresentação não alterou as decisões pontuadas. Mantenha as missões, gabaritos e histórico por sessão somente no laboratório.
