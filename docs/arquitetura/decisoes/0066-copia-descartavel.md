# 0066 · Cópia descartável para análise de performance

Estado · Aceita · 2026-12-22

## Contexto

A [regra de QA](../../../AGENTS.md#permissões-do-qa-intelligence) proíbe alterar o produto investigado, mesmo temporariamente. Uma análise de performance precisa comparar o sistema original com o sistema já modificado. Sem essa comparação, a sugestão de melhoria é só uma hipótese.

Alternativas descartadas:

- Recomendar apenas pela leitura do código. O dev receberia mudanças sem prova de ganho nem de efeito colateral.
- Alterar o produto e desfazer depois. Uma falha no meio deixa o original sujo e apaga a garantia de somente leitura.
- Fazer a alteração em uma branch do repositório do produto. Exige escrita e versionamento no repositório de terceiros.

## Decisão

O proprietário aprovou uma exceção estreita, válida somente para missões de performance:

- nenhum arquivo existente do original é alterado. Se o usuário indicar uma pasta k6 dentro do produto, a ferramenta avisa e só cria arquivos k6 novos depois de confirmação explícita;
- a mudança acontece em uma cópia descartável, fora do repositório do produto e sem remoto Git;
- a cópia nunca recebe commit de entrega, push ou publicação;
- a sugestão sai como diff no relatório, e o dev decide se aplica;
- a carga só roda em endereço local, com banco local e autorização registrada na missão;
- a CLI recusa a carga se o banco for remoto ou não puder ser identificado;
- a execução tem limite de tempo, de taxa e de erros, com parada automática.

A [skill de performance](../../../skills/qa-performance/SKILL.md) orienta o agente e a etapa `qa performance conferir` verifica as condições antes da carga. Os [limites do módulo](../../performance/escopo.md) detalham o que fica fora.

Em 23/12/2026 o proprietário pediu também a prova pela tela, inclusive no ambiente de teste do QA. A decisão ficou assim: a tela pode ser aberta em ambiente compartilhado autorizado, em poucas visitas e somente leitura, para registrar o tempo no navegador. Carga, comparação e mudança de código continuam só no endereço local.

## Consequências

O ganho passa a ser medido antes de ir para o chamado. O custo é manter a cópia, restaurar os dados entre rodadas e reservar tempo de máquina. A medição local não prova o comportamento em banco remoto ou em produção, e o relatório precisa dizer isso. Rever a decisão se for preciso medir em ambiente compartilhado ou alterar o repositório do produto, o que hoje não é permitido.
