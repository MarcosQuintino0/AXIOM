# 0040 · Memória local de produto

Estado · Aceita · 2026-12-19

## Contexto

As investigações repetem descobertas sobre o mesmo produto. Guardar essas descobertas ajuda, mas um fato vencido, um chamado tratado como regra ou um backup antigo pode orientar um veredito errado. O acervo de Knowledge já projeta itens autorizados por versão e não deve mudar de contrato.

## Decisão

Uma biblioteca opcional (`src/context/knowledge/memory.ts`) mantém um registro somente de acréscimo por produto, identificado por organização, escopo e produto. Ela separa observação, hipótese, proposta, regra, conflito e retirada. Só uma regra com confirmação independente, que não venha de chamado, atual, válida, presa às versões atuais dos componentes, sem conflito e fora de quarentena orienta um caso. As demais entradas ficam visíveis como histórico ou memória pendente.

Uma confirmação declara o que verificou: produto completo, entrega, componentes com versão e a chave e o valor da afirmação. Ela só confirma um fato com o mesmo vínculo. Coincidir só a fonte ou a data não basta. Confirmações sem esse vínculo, de registros antigos, continuam legíveis e nunca tornam uma regra confiável. Uma reconciliação exige uma verificação mais nova que a revisão e a confirmação lembradas.

A retenção é definida por classe. Lápides de retirada são permanentes e prevalecem sobre restaurações. Logs brutos são recusados. Execuções guardam só a receita da massa sintética. Uma restauração acontece em pasta separada. Ela coloca todos os fatos em quarentena até uma verificação independente posterior ao backup, com evidência nova. A confirmação pode vir de um item atual do Knowledge pelo contrato público `KnowledgeView`. O resolvedor, a entrada `product`, a autorização e o acervo não mudam. O [guia](../../memoria-local.md) descreve o uso.

## Consequências

Mudança compatível (MINOR). Nada é gravado sem uma pasta explícita, e não há sincronização externa nem integração automática com missões. Ainda não existe trava entre processos para escrita simultânea na mesma pasta, nem comando de CLI. Esses pontos ficam para uma fase posterior. A visão pública do Knowledge não traz escopo nem versões de componentes. Por isso, `checkFromKnowledge` recebe esses dados de quem chama, e a ferramenta não consegue comprová-los.

A decisão limita-se à biblioteca experimental. A operação padrão não importa esta estratégia. Ativação automática exige medição separada.
