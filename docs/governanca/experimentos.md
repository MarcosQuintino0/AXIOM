# Experimentos: medir antes de consolidar

Use quando a entrega só vale se um resultado melhorar: achar mais defeitos, errar menos ou gastar menos. Correção e mudança sem meta de resultado seguem os [critérios de integração](qualidade.md). A [qa-evoluir](../../engineering-skills/qa-evoluir/SKILL.md) investiga a lacuna e a [qa-desenvolver](../../engineering-skills/qa-desenvolver/SKILL.md) conduz a alteração.

## A ordem

1. **Antes do código**, registre em `evals/experiments/AAAA-MM-DD-assunto.md` o commit de referência, a hipótese, a meta, as perdas aceitáveis, o limite de tempo, rodadas e tokens e a regra de parada. Sem limite, não rode campanha.
2. **Protótipo** em `codex/experiment/assunto`, com 3 a 5 testes de comportamento e os testes das travas de segurança que a mudança toca (permissão, escopo, somente leitura). Sem acabamento e sem documentação de uso. Se abrir PR, deixe em rascunho.
3. **Medição** nas mesmas condições para os dois lados: massa, orçamento, modelo, esforço e pedido. Alterne a ordem, limpe o contexto e separe desenvolvimento de reserva cega.
4. **Antes de trocar a arquitetura** por causa de um resultado ruim, repita a medição dentro do limite. Uma rodada só pode ser sorte.
5. **Passou:** escreva os testes completos e a documentação e siga a integração normal.
6. **Não passou ou ficou em dúvida:** código e testes saem juntos, porque a branch não é integrada. Na develop entra só o registro, em um PR sem código. Uma nova rodada exige dizer o que mudou na hipótese ou na evidência.

## O registro

Curto: números dos dois lados (acertos distintos, perdas, falsos positivos, custo, tempo e tentativas inválidas), decisão e motivo. Quando não houver medida, escreva “sem medição”. O gabarito fica fora do alcance de quem investiga. Bases, gravações, sessões e dados de clientes ficam fora do Git. Antes de generalizar um ganho, confira os [critérios de excelência](../criterios-excelencia.md).

## Termômetro

`npm run termometro` mede, em segundos e sem chamar IA, o que partes fixas da ferramenta acertam em casos sintéticos: busca guiada de defeitos, fraquezas no código, pistas de lentidão, veredito de desempenho e travas de segurança. Ele compara com a [referência versionada](../../evals/baselines/termometro.json) e roda depois de cada merge na develop, comparando também com a entrega anterior. Avisa e não bloqueia. Para comparar na sua máquina, use `npm run termometro -- --base PASTA_DA_REVISAO_ANTERIOR`.

- **Piorou** quer dizer que um caso caiu. **Misto** quer dizer que um caiu e outro subiu. Na busca, mudar a ordem das tentativas mexe em vários casos de uma vez: olhe o total antes de concluir.
- A referência guarda quantas vezes cada caso deu certo, inclusive os que a ferramenta ainda erra. Ao mudar um resultado de propósito, rode com `--gravar` no mesmo PR e explique cada linha alterada. Não tire nem suavize um caso para o número subir.
- Ele não mede a investigação feita pela IA nem o que depende de navegador. Os casos são conhecidos e abertos, então não substituem a avaliação cega.

A medição com IA não é automática. Quando fizer falta, alguém a dispara à mão, no máximo uma vez por semana, com os casos, o número de sessões e o custo máximo escritos antes. Nenhum agendamento gasta tokens.
