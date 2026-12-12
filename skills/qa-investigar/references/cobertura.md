# Investigação de escopo amplo

Uma tela pode concentrar várias operações independentes. Antes de distribuir o trabalho, registre o objetivo do usuário, as regras conhecidas, os caminhos de leitura e gravação, as restrições de ambiente e o limite agregado de tempo e consumo. Em tarefas pequenas, mantenha um investigador.

## Divisão do trabalho

- Mapeie os comportamentos pela documentação, pelos pontos de entrada e pelo que o usuário consegue alterar. Priorize risco, frequência de uso, impacto de uma divergência e alterações recentes.
- Escolha responsabilidades com resultados observáveis. Uma mesma regra atravessando componentes precisa de um responsável pela verificação de ponta a ponta. Não divida por extensão de arquivo.
- Forneça uma missão por responsabilidade. Ao testar capacidade de descoberta, preserve o texto do usuário e a documentação permitida. Mantenha o investigador sem histórico de outros testes, resultados conhecidos ou quantidade esperada.
- Prefira cópias independentes da mesma versão inicial em operações que alteram dados. Se o ambiente for compartilhado, separe as massas e registre as dependências. Contabilize todos os agentes e repetições no orçamento global. Em avaliações, mantenha separadas as variantes com orçamentos diferentes.
- Quando um problema impedir outro teste, tente uma pré-condição válida mais simples ou uma via de observação independente autorizada. Registre bloqueios e casos não executados.

## Consolidação

1. Colete os relatos selados antes de compartilhar conclusões. Para cada achado, confira regra, experimento, dados de entrada, efeito, leitura posterior, explicação alternativa e contexto de versão.
2. Reproduza a partir da condição inicial com o histórico de preparação, incluindo operações anteriores que criaram ou alteraram dados. Em cenários temporais, registre a ordem das ações e evidências da ordem das respostas. Uma divergência intermitente precisa de mais investigação.
3. Agrupe duplicatas pela regra violada, condição necessária e efeito, conservando os IDs de evidência. Dois sintomas que desaparecem ao corrigir a mesma causa podem representar um único defeito. Sintomas parecidos em camadas diferentes não provam identidade.
4. Separe problemas demonstrados, expectativas sem sustentação, ambiguidades de requisitos e erros da automação. Relate a cobertura ausente e os limites dos dados. Não interprete silêncio como aprovação de uma área.
5. Para comparar estratégias, informe bugs únicos, falsos positivos, pendências, tempo corrido, tempo somado, planos, erros técnicos e tokens. Só informe taxa de descoberta quando o conjunto de defeitos elegíveis for conhecido. Em um produto real, uma regra sem falha conhecida não contribui para esse denominador.
