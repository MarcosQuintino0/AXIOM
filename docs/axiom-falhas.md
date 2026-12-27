# Investigar uma falha da automação

O Mercado Demo tem um laboratório próprio de falhas. Uma suíte de testes de tela roda em um navegador real contra telas fictícias. Quando um teste falha, o Claude propõe hipótese, casos e diagnóstico, e o motor confere cada passo. O código fica em `src/modules/axiom/failure-lab/`.

## Usar

1. Abra o painel com `AXIOM_AGENTS=1` e escolha Mercado Demo.
2. Clique em **Rodar testes**. Na primeira vez a suíte roda na tela 41 e depois na tela 42, para formar um histórico real.
3. Clique em **Investigar falha**. A investigação continua se você sair da página.

Cada investigação faz duas chamadas ao Claude e pode consumir cota ou gerar cobrança. A AXIOM não impõe prazo nem orçamento a essas chamadas. Você pode cancelar a investigação. Sem `AXIOM_AGENTS=1`, os testes rodam, mas a investigação não é oferecida. Não há resposta simulada no lugar.

## O que falha de verdade

| Teste | O que acontece | Causa preparada |
| --- | --- | --- |
| Saldo zerado após o cancelamento | A tela 42 renomeou o campo e o teste usa o nome antigo | Automação |
| Busca ignora maiúsculas e minúsculas | A versão 4.18.2 compara letra por letra e contraria a regra BUS-002 | Produto |
| Observação preservada depois de salvar | Passa nas duas telas | Nenhuma |

A causa preparada não vai no material enviado ao agente.

## Quem decide o quê

O agente não tem ferramentas. Ele escolhe verificações de uma lista fechada: repetir com outra venda, conferir a regra nos registros sem a tela, comparar os campos e rodar na tela anterior. O motor sempre executa as três primeiras. Um caso sem verificação correspondente fica como sugestão.

A conclusão sai dos registros, e não da opinião do agente. Se as duas divergem, a tela mostra ambas.

| Conclusão | O que precisa estar registrado |
| --- | --- |
| Defeito do produto | A regra não vale nos registros, nas duas execuções |
| Falha da automação | O produto respeita a regra e a cópia corrigida foi validada |
| Falha de ambiente | O teste não avaliou o produto nas duas execuções |
| Inconclusivo | Todo o resto, inclusive uma falha que não se repete |

## O que cada selo garante

| Selo | O que diz |
| --- | --- |
| Certo ou Diferente | O laboratório comparou o esperado com o obtido |
| Executada | A verificação escolhida para o cenário rodou. Não diz que ela respondeu ao cenário inteiro |
| Não avaliada | Faltou o dado, porque o ambiente falhou ou os registros não foram consultados |
| Só sugestão | Nada foi executado para o cenário |

As lacunas que o Claude apontou aparecem junto da conclusão, com o texto original. O motor não confere se cada uma foi respondida.

## Rascunho para o chamado

Só um defeito do produto comprovado gera rascunho. O software monta o texto com o que foi registrado: o que falhou, a versão, a venda usada, os passos com os nomes da tela, o esperado, o obtido e as duas execuções. A causa no código não é investigada, e o rascunho diz isso. Uma execução antiga, sem os dados da venda, recebe o aviso de que eles não foram guardados.

## Correção em uma cópia

O teste é uma especificação em dados, sem código. A única mudança aceita é trocar o campo de um passo por outro que exista na tela. O valor esperado, a regra e os passos não mudam. A cópia existe só em memória e nunca vira arquivo, commit ou push.

A cópia é validada quando passa duas vezes com vendas novas e falha sem a ação principal do teste. Essa última prova rejeita um campo que mostra o valor certo por coincidência. O SHA-256 do original é conferido antes e depois. Se o produto contraria a regra, a mudança é recusada, porque esconderia o defeito.

## Registros e limites

- Execuções, investigações e prints ficam em `mercado-demo/failure-lab/`, dentro da pasta do painel, com resumo SHA-256. Um registro alterado por fora não é usado.
- A resposta do agente é guardada por inteiro, inclusive quando é recusada. Uma chamada com erro não é repetida sozinha.
- Se o painel fechar durante uma investigação, ela fica interrompida e não recomeça sozinha.
- O laboratório lê só os campos que a tela marca para os testes. Em caixa de texto, vale o que está digitado. Senha, campo oculto e outros controles nunca são lidos, e o registro avisa.
- As páginas são entregues ao navegador por interceptação. Nenhuma porta é aberta e outros endereços são bloqueados.
- O laboratório vale só para o Mercado Demo. Ele não lê repositórios nem pipelines reais.

## Verificar em desenvolvimento

Os testes usam um agente de roteiro e nunca chamam o Claude.

```bash
node --import tsx --test tests/unit/axiom-failure-lab.test.ts tests/unit/axiom-proofs-falhas.test.ts tests/browser/axiom-proofs-falhas.test.ts tests/browser/axiom-failure-lab.test.ts tests/browser/axiom-failure-investigation.test.ts tests/browser/axiom-failure-panel.test.ts
```
