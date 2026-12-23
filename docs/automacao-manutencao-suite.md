# Manutenção de uma suíte de API

Guia para quem mantém uma suíte no [formato V3](automacao-v3.md). Vale também
para suítes anteriores, trocando as pastas.

## Onde mudar cada coisa

| Quero mudar                            | Onde                                           |
| -------------------------------------- | ---------------------------------------------- |
| Uma regra, sua fonte ou revisão        | `docs/regras.json`, depois gere de novo        |
| Um caso ou o que ele confere           | `tests/<dominio>/<comportamento>.spec.ts`      |
| Os exemplos de um caso parametrizado   | `tests/<dominio>/dados/`                       |
| Rota, cabeçalho ou corpo enviado       | `src/clientes/`                                |
| Preparo, releitura ou leitura de campo | `src/suporte/`                                 |
| Tipos usados por vários domínios       | `src/compartilhado/`                           |
| Captura das comparações                | `tools/infra/`, fora da rotina                 |
| Núcleo gerenciado                      | Não edite `tools/core/`. Atualize pelo toolkit |

`src/clientes/` só faz chamadas HTTP. `src/suporte/` ajuda a escrever specs e
não decide o que é correto. A regra e o esperado ficam visíveis na spec.
`docs/REGRAS.md` e `docs/COBERTURA.md` são gerados: corrija o catálogo.

## Tipagem

- Trate tudo que vem de fora como `unknown` e valide antes de usar.
- Não use `any` nem conversão de tipo para calar o compilador.
- Dê nomes de domínio aos tipos, como `Pedido` ou `SituacaoDaReserva`.

## Specs claras

Ruim. O título não diz a regra, há duas intenções e o esperado vem da resposta.

```ts
test('teste de frete', async ({ request }) => {
  const r = await request.get('/cotacao?total=200')
  const corpo = await r.json()
  expect(corpo.custo).toBe(corpo.custo)
  expect((await request.delete('/carrinho')).ok()).toBeTruthy()
})
```

Bom. Uma intenção, esperado da regra e ID no título.

```ts
test('Total de R$ 200 tem frete grátis [FRETE-01]', async ({ request }) => {
  const resposta = await cotarFrete(request, { total: 200 })
  expect(resposta.status()).toBe(200)
  const corpo: unknown = await resposta.json()
  expect(campoDaResposta(corpo, ['custo'])).toBe(0)
})
```

- Um `test.describe` por comportamento e uma intenção por teste.
- Cada tentativa prepara os próprios dados e limpa o que criou.
- Comente só o porquê. O que o código faz deve aparecer no nome.

## Quando criar um apoio

Crie quando dois ou mais casos repetem a mesma sequência e o nome explica o que
ela faz. Não esconda dentro do apoio o valor esperado, a comparação central ou
a escolha do cenário. Se o apoio precisa de muitas opções, provavelmente são
dois apoios.

## Manter sem enfraquecer a prova

Quando um teste fica vermelho, descubra a causa: regra, dado, ambiente, teste
ou produto. Para ficar verde, nunca troque o esperado pelo valor observado,
apague uma comparação, aceite correspondência parcial, aumente tentativas ou
pule o caso. O esperado só muda com uma regra aprovada e revisada. Veja
[esperados](automacao-esperados.md). Falha de preparo ou de ambiente se
registra como tal, sem virar defeito nem sucesso.

Antes de refatorar, guarde a captura e os requisitos atuais. Depois, compare com
[`maintenance proofs`](automacao-manutencao.md) e use `maintenance impact` para
saber quais casos uma mudança alcança.

## README da suíte

Deve responder, em poucas linhas, o que a suíte cobre e o que não cobre, como
rodar, o que há em cada pasta e onde estão regras e cobertura. Não inclua
instruções para agentes, rascunhos ou notas de ensaio.

```markdown
# nome-da-suite

## O que cobre

## Como rodar

## Pastas

## Regras e cobertura
```

## Contrato da API

Registre em `docs/` o que a suíte assume sobre a API, com fonte e revisão. Não
copie respostas observadas como se fossem contrato.

```markdown
# API de pedidos (revisão 3)

## POST /pedidos

- Quem pode chamar:
- Entrada: campos, tipos, obrigatórios e limites
- Sucesso: status e campos garantidos
- Recusas: status, condição e o que não pode mudar
- Efeito: o que uma nova leitura deve mostrar
- Fonte:
```
