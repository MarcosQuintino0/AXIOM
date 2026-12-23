# 0065 · Evidência, custo e conhecimento da suíte

Estado · Aceita · 2026-12-23

## Contexto

O [mapa da suíte](0064-manutencao-suite-api.md) distingue caso executado de requisito provado. Uma suíte mais rápida ainda pode ter apagado uma comparação ou copiado um defeito como novo resultado esperado. Outra área precisa saber de onde veio a informação antes de reutilizá-la.

## Decisão

- Comparar os requisitos críticos com uma referência preservada antes da edição. Identidades dinâmicas precisam de vínculo na própria tentativa. A referência e as aprovações ficam sob responsabilidade de quem revisa a suíte.
- Manter separados o inventário de comparações, as sugestões de risco, as lacunas e os resultados dos testes com defeitos controlados. Uma ficha de manutenção delimita a leitura inicial. Uma sugestão de redundância não autoriza excluir um caso.
- Comparar perfis em pares da mesma suíte. Informar ausências de medição. Manter a qualificação pendente quando faltar evidência necessária. O comando não muda a configuração do executor.
- Propor ao acervo registros de teste e de evidência dentro do escopo autorizado. Aplicar pela prévia do onboarding. Um parecer vinculado pode sugerir uma regressão para revisão. A ferramenta não altera o esperado, não confirma regras e não publica automaticamente.

## Consequências

Os [comandos adicionais](../../automacao-manutencao.md) são opcionais. O formato de captura continua compatível. A comparação exige preservar as evidências das duas versões. Sem elas, um resultado atual não reconstitui as validações antigas. A área de QA precisa proteger esses arquivos, inclusive quando só compartilhar uma ficha.

A alternativa de promover um perfil pela duração mediana foi descartada. Ela permitiria economizar tempo omitindo casos, releituras de persistência ou conferências de limpeza. A promoção continua dependendo de revisão e dos controles da suíte.
