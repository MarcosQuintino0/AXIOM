# Experimentos: medir antes de consolidar

Use quando a entrega só vale se um resultado melhorar: achar mais defeitos, errar menos ou gastar menos. Correção e mudança sem meta de resultado seguem os [critérios de integração](qualidade.md). Se mudar o comportamento de descoberta, meça, mesmo sendo correção. A [qa-evoluir](../../engineering-skills/qa-evoluir/SKILL.md) investiga a lacuna e a [qa-desenvolver](../../engineering-skills/qa-desenvolver/SKILL.md) conduz a alteração.

## A ordem

1. **Antes do código**, registre em `evals/experiments/AAAA-MM-DD-assunto.md` o commit de referência, a hipótese, a meta, as perdas aceitáveis, o limite de tempo, rodadas e tokens e a regra de parada. Sem limite, não rode campanha.
2. **Protótipo** em `codex/experiment/assunto`, com 3 a 5 testes de comportamento e os testes das travas de segurança que a mudança toca (permissão, escopo, somente leitura). Os testes das travas passam antes da medição. Sem acabamento e sem documentação de uso. Se abrir PR, deixe em rascunho.
3. **Medição** nas mesmas condições para os dois lados: massa, orçamento, modelo, esforço e pedido. Alterne a ordem, limpe o contexto e separe desenvolvimento de reserva cega.
4. **Antes de trocar a arquitetura** por causa de um resultado ruim, repita a medição dentro do limite. Uma rodada só pode ser sorte.
5. **Passou:** escreva os testes completos e a documentação e siga a integração normal.
6. **Não passou ou ficou em dúvida:** código e testes saem juntos, porque a branch não é integrada. Na develop entra só o registro, em um PR sem código. Uma nova rodada exige dizer o que mudou na hipótese ou na evidência.

## O registro

Curto: números dos dois lados (acertos distintos, perdas, falsos positivos, custo, tempo e tentativas inválidas), decisão e motivo. Quando não houver medida, escreva “sem medição”. O gabarito fica fora do alcance de quem investiga. Bases, gravações, sessões e dados de clientes ficam fora do Git. Antes de generalizar um ganho, confira os [critérios de excelência](../criterios-excelencia.md).

## Medição periódica

A medição periódica com IA não é automática. Quando fizer falta, alguém a dispara à mão, no máximo uma vez por semana, com os casos, o número de sessões e o custo máximo escritos antes. Nenhum agendamento gasta tokens.
