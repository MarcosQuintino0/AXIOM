# Guia de autoria de suíte de API

Para quem escreve specs de API com Playwright. O que provar vem do plano e da
[ficha de autoria](automacao-api-fluxo.md#ficha-de-autoria-para-c). Aqui está
como escrever. Os [padrões de automação](automacao-padroes.md) continuam
valendo.

## Estrutura

```text
tests/<dominio>/<comportamento>.spec.ts   casos
src/clientes/                             chamadas HTTP
src/suporte/                              captura e apoio
src/suporte/<dominio>/                    só com reuso real
src/dados/, src/compartilhado/            só quando precisar
docs/                                     APIs, testes e REGRAS.md
tools/                                    núcleo gerenciado, não edite
```

Suíte nova nasce assim. Suíte anterior continua com `src/clients/` e
`src/support/`, e o gerador respeita essas pastas. Suítes de tela não mudam.
Com `--layout v3`, a captura vai para `tools/infra/`. Os
[contratos da V3](automacao-v3.md) reúnem os formatos e comandos.

`docs/` descreve a suíte. Guias de trabalho, pareceres, análises e diários de
agentes ficam no espaço de QA fora dela. O aceite em `docs/acceptance/`
continua lá, porque o gerador depende dele. O catálogo `docs/REGRAS.md` sai do
[manifesto de regras](automacao-regras.md).

## Escrita

- Em suíte nova, domínio, variáveis, funções, comentários e mensagens são em
  português.
- Não traduza o que vai na rede: rotas, chaves JSON, enums e cabeçalhos.
  Nomes de bibliotecas e termos técnicos consagrados também ficam.
- Ao chamar `exigirStatus` ou `resumoSeguroDaResposta`, informe em `rota`
  um modelo como `/reservas/:id`. Mantenha valores sensíveis fora da rota
  usada no diagnóstico. O filtro pode deixar passar valores curtos sem
  formato conhecido.
- Suíte existente mantém sua convenção.
- Cada arquivo tem uma responsabilidade.
- Use `test.step` nas etapas que ajudam a ler a falha.
- Deixe na spec os valores e a intenção. Não esconda o esperado em um apoio.
- Comentário explica o motivo ou um limite específico.
- O título diz a condição e o efeito e termina com `[ID]`.
- O cabeçalho traz Escopo, Limite, Regra e Fonte em linguagem simples.
- Em cada linha de Fonte use o caminho e a âncora exatos do plano, sem
  texto adicional. A auditoria compara a referência inteira com a fonte.

## Uma intenção por teste

- `test.describe` diz a operação ou o comportamento. O título diz a condição e
  o efeito. Juntos, eles bastam para saber o que quebrou.
- Cada variação da regra é um caso, com ID próprio. Use a
  [forma parametrizada](automacao-v3.md#casos-parametrizados) em vez de um laço
  dentro do teste, que para na primeira falha e esconde as demais.
- Uma sequência fica em um só teste quando a ordem é a própria regra, como
  repetir um cancelamento. Dê nome às etapas com `test.step`.
- Cada tentativa cria e limpa seus dados. Não passe estado de um teste a outro
  por variável do módulo.
- Compare campo a campo. Um objeto inteiro exige o que a regra não prometeu e
  dificulta ler a falha.
- Depois de gravar, faça um GET novo do registro e, quando a operação puder
  atingir outros, de um vizinho que não deveria mudar.

## Proteger o esperado

O esperado sai da regra aprovada e fica escrito antes da primeira execução. A
[conferência dos esperados](automacao-esperados.md) registra a origem de cada
valor e o parecer de quem não viu a resposta do produto.

Quando o teste falha, o esperado não muda por causa da falha. Não apague a
comparação, não aumente a tolerância e não use `skip` para liberar a entrega.

| Situação | O que fazer |
| --- | --- |
| O produto contraria a regra vigente | Mantenha o teste vermelho e encaminhe a investigação. |
| A regra mudou | Peça a nova revisão ao responsável e refaça o parecer. |
| O teste contrariava a regra | Corrija com a citação da regra e um novo parecer. |
| A regra não diz | Pergunte. Até lá, o caso é caracterização ou fica fora. |

Caracterização descreve o comportamento atual e não conta como regra cumprida.

## Exemplo

O cliente fica em `src/clientes/reservas.ts`, só faz chamadas e devolve
`{ status, corpo }`. A spec fica em `tests/reservas/cancelar.spec.ts`.

```ts
/**
 * Escopo: cancelamento de uma reserva confirmada.
 * Limite: não cobre reembolso nem aviso por e-mail.
 * Regra: RES-01, cancelar muda a situação para CANCELADA.
 * Fonte: docs/contrato.md#cancelamento
 */
import { buscarReserva, cancelarReserva, criarReserva } from '../../src/clientes/reservas.ts'
import { lerCampo } from '../../src/suporte/conferencia.ts'
import { provarEfeito } from '../../src/suporte/efeitos.ts'
import { exigirStatus } from '../../src/suporte/exposicao.ts'
import { test } from '../../src/suporte/teste.ts'

test.describe('Cancelamento de reservas', () => {
  test('Cancelar uma reserva confirmada grava a situação CANCELADA [reservas.cancelar]', async ({
    request,
    capture,
    conferir,
  }) => {
    const criada = await capture.phase('preparation', () => criarReserva(request))
    exigirStatus({ status: criada.status, metodo: 'POST', rota: '/reservas' }, 201)
    const id = lerCampo(criada.corpo, 'reserva.id') as string
    capture.bindEntity('reserva', id)
    const entidade = { apelido: 'reserva', campo: 'reserva.id' }

    const cancelamento = await test.step('cancelar e reler a reserva', () =>
      provarEfeito(capture, {
        criterio: 'reservas.cancelar.situacao',
        alvo: 'reserva',
        entidade,
        ler: () => buscarReserva(request, id),
        executar: () => cancelarReserva(request, id),
        antes: { status: 200, campos: { 'reserva.situacao': 'CONFIRMADA' } },
        depois: { status: 200, campos: { 'reserva.situacao': 'CANCELADA' } },
      }),
    )

    conferir({
      criterio: 'reservas.cancelar.resposta',
      etapa: 'api',
      alvo: 'cancelamento',
      corpo: cancelamento,
      campos: { status: 200 },
    })
  })
})
```

`provarEfeito` devolve o retorno de `executar` para conferir a resposta à
parte. Só exija da resposta o que a regra garante. O exemplo supõe laboratório
descartável. Fora dele, siga a [massa e recuperação](automacao-api-dados.md).

## Quando usar cada apoio

Os apoios vêm em projetos criados com `--with-data`.

| Apoio | Use para |
| --- | --- |
| `conferir` / `conferirCampos` | Comparar vários campos de um corpo já recebido. |
| `lerEConferir` | Fazer a leitura na fase `transport` ou `readback` e comparar depois dela. |
| `provarEfeito` | Ler antes, executar a operação e ler de novo. |
| `provarRecusa` | Mostrar que a operação recusada não mudou o estado. |
| `registrarProvaPendente` | Declarar o efeito que ficou sem leitura. |
| `conferirRespostaSegura` | Procurar detalhe interno em resposta de erro. |

`conferir` recebe `criterio`, `etapa` (`api`, `persistence` ou `request`),
`alvo`, `corpo` e `campos`, com `ausentes` e `entidade` opcionais. Cada campo
gera uma leitura de valor simples na captura. Sem campo e sem ausente, a
chamada é recusada. Campo que não veio é divergência. Para conferir de quem é o
resultado, fixe o ID com `capture.bindEntity` e passe `entidade`. O campo do ID
não se repete em `campos`. `lerEConferir` valida critério, alvo, etapa, fase,
campos e apelido antes de executar `ler`. Só a captura sabe se o apelido foi
fixado, então chame `bindEntity` antes.

## Efeito e recusa

Depois de POST, PUT, PATCH ou DELETE, faça um GET independente quando houver.
`provarEfeito` recebe `criterio`, `alvo`, `entidade`, `ler`, `executar`,
`antes`, `depois` e, se precisar, `vizinhos`.

- `ler` devolve `{ status, corpo }` e faz um GET novo a cada chamada.
- `antes` e `depois` têm `status` e, se houver corpo, `campos` e `ausentes`.
  Precisam diferir no status ou em um campo. Sucesso com corpo exige campo e
  `entidade`. A leitura de `antes` divergente impede a operação.
- `vizinhos` é uma lista de `{ alvo, ler, campos, entidade? }` para o que deve
  permanecer igual, como outra reserva do mesmo cliente. Cada um é relido antes
  e depois.

Na recusa, use `provarRecusa` com `estado` no lugar de `antes` e `depois`.
`conferirResposta` é obrigatória: sem ela, a chamada é recusada antes de
qualquer leitura ou operação. Compare nela o status e o erro da recusa. O apoio
não detecta uma função que não compara nada, e isso fica para a revisão.
Confira os efeitos colaterais e a persistência que a regra pede.

Não há espera nem repetição de leitura. Se a gravação for assíncrona, a
releitura imediata pode divergir. Defina outra prova com quem responde pela
regra.

## Quando não há leitura

Sem GET autorizado, chame `registrarProvaPendente` com o `testInfo` do caso e
`{ criterio, efeito, motivo }`. Ele só anota `prova-pendente` no caso. O
executor pode terminar verde, mas o efeito continua sem prova. Leve a pendência
para a entrega e não presuma sucesso pela resposta da escrita.

## Respostas de erro

Passe toda resposta de erro por
`conferirRespostaSegura(capture, { criterio, alvo, resposta, aceitos })`.
`resposta` leva `texto` e `tipoConteudo`. Quando o contrato não prevê corpo,
passe `semCorpo: true` com o `texto` vazio que foi lido. Sem `texto`, a resposta
não é avaliada. Campo com nome de credencial pede revisão também quando o valor
é numérico ou está aninhado. Valor mascarado, booleano ou nulo não pede. Em
campo com texto digitado por usuário, pode informar
`camposDeTextoLivre`. O apoio procura rastro de pilha, detalhe interno de banco
e segredo no que já foi recebido. Indício inequívoco reprova. Indício ambíguo
também reprova até a revisão registrar o motivo em `aceitos`, por categoria.
Corpo ausente, binário ou acima de 1 MiB interrompe o caso. O corpo não é
impresso.

Para interromper uma preparação com status inesperado sem expor o corpo, use
`exigirStatus`.

Isso não é teste de segurança e não analisa logs do servidor.

## Limites

- Os apoios comparam só o que a spec declara.
- A independência do GET e a origem do esperado dependem de revisão.
- A captura aceita até 200 comparações e 200 fases por tentativa.
- O resultado continua em `manual-review`. Veja a
  [captura](automacao-api-captura.md).

## Conferir antes de entregar

```powershell
npx --no-install tsc --noEmit
npx --no-install playwright test --list
qa automation standards check --project C:\QA\suites\reservas-api --profile api
qa automation rules check --project C:\QA\suites\reservas-api --manifest docs/regras.json
```

## Revisão por D

- As comparações exigidas foram de fato executadas, segundo o relatório.
- O inventário nativo traz os casos previstos.
- A suíte não carrega documentos de trabalho.
- Cada regra do catálogo aponta para o caso certo ou mostra a lacuna.
- Todo esperado de aceite passou por `qa automation oracle check` com o selo
  guardado pelo operador, e nenhuma comparação enfraqueceu desde a versão
  anterior.
- Toda prova pendente continua visível na entrega.

## Checklist de quem lê

Os comandos cuidam do que é objetivo. Isto fica para uma pessoa.

- [ ] Os nomes dizem o que as coisas são no negócio?
- [ ] O título permite saber o que quebrou sem abrir o código?
- [ ] Os comentários explicam algo que o código não mostra?
- [ ] Dá para ler o esperado na própria spec?
- [ ] O apoio é pequeno e usado mais de uma vez?

## Adotar em suíte existente

1. Confirme que a suíte tem `tools/core/api-capture.ts`. Se não tiver ou for
   antiga, use a [atualização do toolkit](automacao-atualizar.md).
2. Crie uma suíte nova com `--with-data` em uma pasta de QA separada.
3. Copie de `src/suporte/` para `src/support/` da suíte existente os arquivos
   `conferencia.ts`, `teste.ts`, `efeitos.ts` e `exposicao.ts`. Eles passam a
   ser código da suíte. Não edite `tools/core/`.
4. Importe `test` de `src/support/teste.ts` nas specs que forem usar os apoios.
   Mantenha pastas, idioma e reporters atuais.
5. Rode as conferências acima e revise a diferença.
