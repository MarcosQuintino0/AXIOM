# Escolher e escrever os casos

## Escolher

Para cada regra, pergunte: **qual erro plausível de um desenvolvedor quebraria isto e o usuário sentiria?** Um caso existe para acusar um erro assim.

Primeiro, varra a regra e anote o que ela alcança. Cada item é um erro diferente e merece um caso, mesmo quando o resultado é igual:

- cada situação, tipo, perfil ou opção que ela cita, e não só um exemplo;
- quando ela diz o que é válido: vazio, só espaços, zero, negativo, decimal e formato errado;
- cada ação que ela governa e cada lugar da tela onde a ação existe. "Criar ou editar" pede um caso que cria e outro que edita, e o `check` recusa a falta;
- cadastro inativo, vencido ou já usado, quando ela fala em disponível, válido ou único;
- em regra de data: virada do dia e do mês, e usuário em fuso diferente do servidor. Se a fonte não diz de quem é o dia, isso é pergunta.

A regra citada vale inteira, mesmo quando o pedido só menciona parte dela: o pedido diz qual tela proteger, não qual metade da regra. O que a regra não decide continua sendo pergunta. Só descarte um caso quando outro já acusa o mesmo erro com a mesma classe de valor.

Depois percorra a lista e use o que se aplica:

- **Caminho principal** até o efeito final, relido depois de recarregar ou por outra via.
- **Limites**: o último valor aceito e o primeiro recusado, dos dois lados. Texto com espaços nas pontas quando a regra fala em tamanho.
- **Recusas**: nada foi gravado e a tela não anuncia sucesso.
- **Permissão**: quem pode e quem não pode, sempre pela tela. Entre com o perfil proibido e abra o lugar onde a ação fica. Se a fonte diz o que ele vê ali, confira isso. Se ela só diz quem pode, confira que nada foi gravado e leve a dúvida à conversa: "a tela pode oferecer a ação e recusar só no fim?". No mesmo teste, a chamada direta com esse perfil mostra que o servidor também recusa. O `check` barra o caso `permissao` que não abre a tela.
- **Estado**: ação indisponível fora do estado certo.
- **Cálculo**: valores desiguais e quantidades maiores que 1, com o esperado calculado por você a partir da regra. Dados redondos ou iguais escondem erro.
- **Listas**: filtro com itens que entram e itens que ficam de fora, ordem com três valores distintos, borda de data. Troca de página com três páginas, a última com um item: com duas, um salto errado cai na última e passa despercebido.
- **Limite que não dá para criar**, como um registro às 23:59 de ontem: confira o que a tela pede ao servidor, quando a fonte define esse limite, ou simule a resposta. Só diga que ficou sem proteção depois de tentar os dois.
- **Ações da tela**: cada botão que o mapa mostrou tem caso ou motivo para não ter. Ao editar ou remover uma linha entre três, as outras duas ficam intactas na tela e no que foi gravado.
- **Consistência**: o que uma tela altera aparece certo na outra (saldo, estoque, situação).
- **Falha e pressa**: erro ao gravar não vira sucesso, erro ao carregar não vira lista vazia, dois cliques criam um só.
- **Acessibilidade**: uma verificação com axe na tela principal, limitada a problemas graves. Se já nasce reprovada, registre como defeito com a regra que a exige ou como pergunta se não houver regra.

Marque como `critico` o que envolve dinheiro, gravação, permissão ou perda de dado.

## Exemplo completo

O teste. Quem não programa precisa conseguir ler e explicar o que ele faz:

```ts
/** Regras RES-R4 e RES-R5, em docs/regras.md. O e-mail enviado ao hóspede fica fora. */
import { novaReserva } from '../../dados/reservas.ts'
import { expect, test } from '../../suporte/teste.ts'

test.describe('Recepção > Reserva > Cancelamento', () => {
  test(
    'deve recusar o cancelamento quando o motivo tem menos de 10 letras',
    { tag: '@RES-07' },
    async ({ reservasGravadas, paginaDaReserva }) => {
      // Preparação
      const reserva = await reservasGravadas.criar(novaReserva())
      await paginaDaReserva.abrir(reserva.id)

      // Ação
      await paginaDaReserva.cancelar({ motivo: 'x'.repeat(9) })

      // Validação
      await expect(paginaDaReserva.erroDoMotivo).toHaveText('Explique o motivo com pelo menos 10 letras')
      const gravada = await reservasGravadas.buscar(reserva.id)
      expect(gravada.situacao, 'a reserva continua ativa').toBe('ATIVA')
    },
  )
})
```

A tela, em `telas/pagina-da-reserva.ts`. Uma classe por tela, em três partes:

```ts
import { type Locator, type Page, test } from '@playwright/test'

import { esperarResposta } from '../tools/espera.ts'

/** Detalhe de uma reserva, aberto pela recepção. */
export class PaginaDaReserva {
  readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  // ---------- O que a pessoa vê ----------

  get erroDoMotivo(): Locator {
    return this.page.getByRole('alert')
  }

  // ---------- O que a pessoa faz ----------

  async abrir(id: number): Promise<void> {
    await test.step('Abre a página da reserva', async () => {
      await this.page.goto(`/recepcao/reservas/${id}`)
      await this.botaoCancelar.waitFor()
    })
  }

  async cancelar({ motivo }: { motivo: string }): Promise<void> {
    await test.step(`Preenche o motivo com "${motivo}"`, () => this.campoMotivo.fill(motivo))
    await test.step('Clica no botão "Cancelar reserva"', () => this.botaoCancelar.click())
  }

  // ---------- Apoio ----------

  private get campoMotivo(): Locator {
    return this.page.getByRole('textbox', { name: 'Motivo' })
  }

  private get botaoCancelar(): Locator {
    return this.page.getByRole('button', { name: 'Cancelar reserva' })
  }
}
```

Os dados, em `dados/reservas.ts`. O que a pessoa escolheria tem valor padrão válido, e o teste só informa o que importa para ele:

```ts
import type { ChamarApi } from '../tools/api.ts'
import { identidade } from '../tools/identidade.ts'
import type { Limpeza } from '../tools/limpeza.ts'

export interface NovaReserva {
  hospede: string
  diarias: number
}

export interface ReservaGravada extends NovaReserva {
  id: number
  situacao: string
}

/** Uma reserva válida, com hóspede único para não se misturar com a de outro teste. */
export function novaReserva(escolhas: Partial<NovaReserva> = {}): NovaReserva {
  return { hospede: `Maria Souza ${identidade().codigo()}`, diarias: 2, ...escolhas }
}

/** Cria e lê reservas direto no servidor. O que foi criado é apagado no fim do teste. */
export function conectarReservasGravadas(chamar: ChamarApi, limpeza: Limpeza) {
  return {
    async criar(reserva: NovaReserva): Promise<ReservaGravada> {
      const gravada = await chamar<ReservaGravada>('POST', '/api/reservas', { dados: reserva })
      limpeza.registrar(`reserva ${gravada.id}`, () => chamar('DELETE', `/api/reservas/${gravada.id}`))
      return gravada
    },
    buscar: (id: number) => chamar<ReservaGravada>('GET', `/api/reservas/${id}`),
  }
}
```

Em `suporte/teste.ts`, cada tela e cada assunto de dados vira uma fixture com o nome que o teste usa: `paginaDaReserva: ({ page }, usar) => usar(new PaginaDaReserva(page))`.

## Escrever

### O teste

- **Três partes**, sempre com os comentários `// Preparação`, `// Ação` e `// Validação`. A ação é o que a regra descreve; abrir a tela e criar dados é preparação. O `check` recusa a falta.
- **Título**: começa com "deve" ou "não deve" e diz a condição, em até 90 caracteres. Cada afirmação do título tem um `expect`; o que não tem sai do título.
- **`describe`**: o caminho até o assunto, como a pessoa chega nele: `Recepção > Reserva > Cancelamento`.
- **Código do caso** só na etiqueta, `{ tag: '@RES-07' }`. Os códigos seguem a ordem em que aparecem.
- **Tamanho**: até 40 linhas, uma ação principal. O que se repete em dois testes ganha nome em `telas/` ou `dados/`, sem esconder a validação.
- **Validação visível no teste**, com uma frase no segundo argumento do `expect` quando o valor sozinho não explica o que está sendo cobrado.
- **Comentário** explica o que o código não mostra: por que aquele valor, por que aquela espera. Não repete a linha de baixo nem fala da ferramenta de prova.

### Nomes

- Do negócio, em português e por extenso: `produtoMaisBarato`, `cadastrarProduto`, `erroDoMotivo`. Nunca uma letra, abreviação, `A`/`B` ou nome genérico como `dados`, `item`, `resultado`. O `check` recusa nome de uma letra.
- A função diz o que a pessoa faz e recebe o valor. Dados com mais de um campo são objetos com nome, não listas por posição.
- Código do sistema fica em `dados/`: o teste lê `precoEmCentavos`, não `price_cents`.
- Dado sorteado parece dado de verdade: `Camiseta Azul 7K2PQX`, com `identidade().codigo()`. Só use letras soltas quando o campo recusa o resto.

### Lugar

- `tests/TELA/assunto.spec.ts`: uma pasta por tela e um assunto por arquivo (`tests/produtos/cadastrar-produto.spec.ts`), até 300 linhas.
- `telas/`: um arquivo por tela que a pessoa reconhece. Lista, cadastro e detalhe são três telas. Localizador, rota e espera só existem aqui.
- `dados/`: um arquivo por assunto, sobre `clienteApi`. `suporte/`: login, falhas simuladas e fixtures.
- `tools/` é do kit. Lá você só edita `plano.json` e, se preciso, `ambiente.ts`.

### Fidelidade à regra

- **Cada `expect` responde a um trecho da fonte.** Texto do aviso, código HTTP, botão que some ou fica desabilitado, parâmetro na URL, valor inicial e tamanho de página só entram quando a regra diz. Se ela só diz que é recusado, confira que nada foi gravado e que a tela não anuncia sucesso. Se ela só diz quem pode, confira que os outros não conseguem, sem exigir aviso, título ou botão escondido.
- **A regra vale onde ela diz que vale.** "Inativo some da vitrine" não decide o que o painel mostra. Comentário no código que explica o caso também não decide: vira pergunta.
- **Esperado**: constante ou conta feita a partir da regra e dos dados que você criou. Nunca lido da própria tela.
- **Garantia geral**: caso `INV-…` tem teste separado e cita `docs/garantias.md` no cabeçalho. Não some a garantia ao teste de outra regra.

### Força

- **Conferência de gravação**: releia por outra via (API ou tela recarregada). O aviso de sucesso sozinho não prova nada.
- **Conferência de ausência**: primeiro prove que a tela terminou de carregar, depois que o item não está.
- **Partida diferente da chegada**: antes da ação, a tela mostra outra coisa. Para provar a opção que já vem escolhida, passe por outra e volte. Senão o teste passa com o botão quebrado.
- **Recusa pelo motivo certo**: tudo o mais no formulário está válido, para que a recusa só possa vir da regra testada. Na API, erro 500 não é recusa: `rejects.toThrow(/respondeu 4\d\d/)`, ou o código exato quando a fonte diz.
- **Sem "se der"**: nunca condicione um passo ao que a tela mostra (`if (await campo.count())`). O teste passaria sem exercitar a regra. Se a tela impede a ação, afirme o impedimento: a opção proibida não está na lista e a permitida está. Prove também a recusa ao gravar, quando o dado muda com a tela já aberta.
- **Resposta simulada**: só para falha, atraso ou dado que o sistema não deixa criar. Para falha use `falharChamada(page, 'POST', '/api/reservas')`, de `suporte/respostas.ts`: a prova confere se o teste percebe quando ela não acontece. O resto fica no mesmo arquivo e nunca refaz filtro, ordem ou página do servidor.

### Estabilidade

- **Localizador**: papel e nome acessível, depois rótulo, depois texto. Dentro de linha ou cartão, filtre pelo dado do teste. Nunca classe, posição, `id` ou estrutura de HTML. Sem nome acessível, use o localizador mais estável e anote a falta.
- **Valor ao lado de um rótulo**: localize a linha, o grupo ou o cartão e confira o valor nele. Sem recipiente com nome, procure o texto inteiro: ``getByText(`Total: ${valor}`)``. Achar só o rótulo quebra quando o valor muda de elemento, e o `check` recusa.
- **Espera**: pela condição que o usuário vê. Antes da primeira ação, espere o último dado que a tela carrega. Quando a tela troca uma lista por outra parecida, use `esperarResposta`, de `tools/espera.ts`. Nunca tempo fixo.
- **Dados**: cada teste cria os seus pela API, com nome único, e registra a limpeza logo depois de criar, com nome que começa pelo tipo (`produto 123`). Crie só o que separa o certo do errado e, se forem muitos, em paralelo. O que a tela faz hoje pode dimensionar o preparo, como o tamanho da página, mas nunca o esperado. Nunca conte com registro fixo, ordem da lista ou total geral. Listas compartilhadas são filtradas pelo dado do teste.
- **Limpeza**: exclua o que criou, pelo ID que a criação devolveu e não pelo nome. O que não dá para excluir vai ao estado final do sistema (concluído, cancelado, inativo), sem reservar estoque nem ficar em andamento. Depois da suíte, confira se sobrou algo.
- **Datas**: fixe o relógio com `page.clock` quando o resultado depender de hoje. Pense no fuso.

## Lista de valores

Use só quando muda um valor simples e todo o resto é igual. Cada linha é um caso do plano.

```ts
const motivosRecusados = [
  { codigo: '@RES-08', descricao: 'está vazio', motivo: '' },
  { codigo: '@RES-09', descricao: 'só tem espaços', motivo: '            ' },
  { codigo: '@RES-10', descricao: 'tem 9 letras', motivo: 'abcdefghi' },
]

for (const { codigo, descricao, motivo } of motivosRecusados) {
  test(`deve recusar o cancelamento quando o motivo ${descricao}`, { tag: codigo }, async ({ reservasGravadas, paginaDaReserva }) => {
    // Preparação
    …
  })
}
```

A lista é uma constante com nome, com valores escritos por extenso, e o laço só registra o teste. Se uma linha pede função, preparo ou validação diferente, ela vira um teste próprio, mesmo que se pareça com o vizinho. Caso com regra `INV-…` não usa lista.
