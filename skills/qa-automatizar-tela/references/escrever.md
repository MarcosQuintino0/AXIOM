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
- **Permissão e estado**: quem pode e quem não pode; ação indisponível fora do estado certo.
- **Cálculo**: valores desiguais e quantidades maiores que 1, com o esperado calculado por você a partir da regra. Dados redondos ou iguais escondem erro.
- **Listas**: filtro com itens que entram e itens que ficam de fora, ordem com três valores distintos, borda de data. Troca de página com três páginas, a última com um item: com duas, um salto errado cai na última e passa despercebido.
- **Limite que não dá para criar**, como um registro às 23:59 de ontem: confira o que a tela pede ao servidor, quando a fonte define esse limite, ou simule a resposta. Só diga que ficou sem proteção depois de tentar os dois.
- **Ações da tela**: cada botão que o mapa mostrou tem caso ou motivo para não ter. Ao editar ou remover uma linha entre três, as outras duas ficam intactas na tela e no que foi gravado.
- **Consistência**: o que uma tela altera aparece certo na outra (saldo, estoque, situação).
- **Falha e pressa**: erro ao gravar não vira sucesso, erro ao carregar não vira lista vazia, dois cliques criam um só.
- **Acessibilidade**: uma verificação com axe na tela principal, limitada a problemas graves. Se já nasce reprovada, registre como defeito com a regra que a exige ou como pergunta se não houver regra.

Marque como `critico` o que envolve dinheiro, gravação, permissão ou perda de dado.

## Escrever

```ts
/**
 * Escopo: cancelamento de reserva pela tela de detalhe.
 * Limite: não cobre o e-mail enviado ao hóspede.
 * Regra: RES-R4. Fonte: docs/fontes/reservas.md.
 */
test.describe('Cancelar reserva', () => {
  test('Motivo com 9 letras é recusado e a reserva continua ativa [RES-07]', async ({ reserva, telaReserva, api }) => {
    await telaReserva.abrir(reserva.id)
    await telaReserva.cancelar('123456789')

    await expect(telaReserva.erro).toHaveText('Explique o motivo com pelo menos 10 letras')
    expect(await api.situacao(reserva.id)).toBe('ATIVA')
  })
})
```

- **Título**: condição e efeito, com o ID no fim, em até 90 caracteres. Quem lê só o título sabe o que quebrou. Cada afirmação do título tem um `expect`; o que não tem sai do título. Os testes de um arquivo ficam em `describe` e os IDs seguem a ordem em que aparecem.
- **Tamanho**: 5 a 20 linhas. Preparo na fixture, ação na tela, conferência no teste. Sem comentário que repete o código.
- **Lugar certo**: siga a tabela do `README.md` da suíte. Todo localizador, rota e ação ficam em `src/telas`, dados e cartões em `src/massa` sobre `clienteApi`, uma função por assunto, e a conferência fica visível no teste. O que se repete em dois testes ganha um nome em um lugar só.
- **Nomes**: do negócio e em português. O papel do dado aparece no nome (`foraDoFiltro`, `vizinhoAnterior`), nunca em `A`, `B` ou texto invertido. A função diz tudo o que faz (`abrirComItem`, não `preencher`) e recebe o valor esperado em vez de escondê-lo. Dados com mais de um campo são objetos com nome, não listas por posição.
- **Localizador**: papel e nome acessível, depois rótulo, depois texto. Dentro de linha ou cartão, filtre pelo dado do teste. Nunca classe, posição, `id` ou estrutura de HTML. Sem nome acessível, use o localizador mais estável e anote a falta.
- **Valor ao lado de um rótulo**: localize a linha, o grupo ou o cartão e confira o valor nele. Sem recipiente com nome, procure o texto inteiro: ``getByText(`Total: ${valor}`)``. Achar só o rótulo quebra quando o valor muda de elemento, e o `check` recusa.
- **Cada `expect` responde a um trecho da fonte.** Texto do aviso, código HTTP, botão que some ou fica desabilitado, parâmetro na URL, valor inicial e tamanho de página só entram quando a regra diz. Se ela só diz que é recusado, confira que nada foi gravado e que a tela não anuncia sucesso. Se ela só diz quem pode, confira que os outros não conseguem, sem exigir aviso, título ou botão escondido.
- **Garantia geral**: caso `INV-…` tem teste separado e cita `docs/garantias.md` no cabeçalho. Não some a garantia ao teste de outra regra.
- **Espera**: pela condição que o usuário vê. Antes da primeira ação, espere o último dado que a tela carrega. Nunca tempo fixo.
- **Dados**: cada teste cria os seus pela API, com nome único, e registra a limpeza logo depois de criar, com nome que começa pelo tipo (`produto 123`). Crie a menor quantidade que separa o certo do errado e, se forem muitos, em paralelo. O que a tela faz hoje pode dimensionar o preparo, como o tamanho da página, mas nunca o esperado: se mudar, o teste falha no preparo com mensagem clara. Nunca conte com registro fixo, ordem da lista ou total geral. Listas compartilhadas são filtradas pelo dado do teste.
- **Limpeza**: exclua o que criou, pelo ID que a criação devolveu e não pelo nome. O que não dá para excluir vai ao estado final do sistema (concluído, cancelado, inativo), sem reservar estoque nem ficar em andamento. Depois da suíte, confira se sobrou algo.
- **Conferência de gravação**: releia por outra via (API ou tela recarregada). O aviso de sucesso sozinho não prova nada.
- **Conferência de ausência**: primeiro prove que a tela terminou de carregar, depois que o item não está.
- **Sem "se der"**: nunca condicione um passo ao que a tela mostra (`if (await campo.count())`). O teste passaria sem exercitar a regra. Se a tela impede a ação, afirme o impedimento: a opção proibida não está na lista e a permitida está. Prove também a recusa ao gravar, quando o dado muda com a tela já aberta.
- **Recusa pelo motivo certo**: tudo o mais no formulário está válido, para que a recusa só possa vir da regra testada. Na API, erro 500 não é recusa: `rejects.toThrow(/respondeu 4\d\d/)`, ou o código exato quando a fonte diz.
- **Partida diferente da chegada**: antes da ação, a tela mostra outra coisa. Para provar a opção que já vem escolhida, passe por outra e volte. Senão o teste passa com o botão quebrado.
- **Resposta simulada**: só para falha, atraso ou dado que o sistema não deixa criar. Para falha use `falharChamada(page, 'POST', '/api/reservas')`, de `src/suporte/respostas.ts`: a prova confere se o teste percebe quando ela não acontece. O resto fica no mesmo arquivo e nunca refaz filtro, ordem ou página do servidor.
- **Esperado**: constante ou conta feita a partir da regra e dos dados que você criou. Nunca lido da própria tela.
- **Vários valores da mesma regra**: use a [tabela de valores](#tabela-de-valores).
- **Datas**: fixe o relógio com `page.clock` quando o resultado depender de hoje. Pense no fuso.
- **Arquivo**: um assunto por spec, em `tests/ASSUNTO/nome.spec.ts`, até 200 linhas.

## Tabela de valores

Quando só o dado muda, escreva uma linha por valor. Cada linha é um caso do plano e aparece com o próprio nome no relatório.

```ts
const RECUSADOS = [
  { titulo: 'Motivo vazio é recusado [RES-08]', motivo: '' },
  { titulo: 'Motivo só com espaços é recusado [RES-09]', motivo: ' '.repeat(12) },
  { titulo: 'Motivo com 9 letras é recusado [RES-10]', motivo: 'a'.repeat(9) },
]

for (const { titulo, motivo } of RECUSADOS) {
  test(titulo, async ({ reserva, telaReserva, api }) => {
    await telaReserva.abrir(reserva.id)
    await telaReserva.cancelar(motivo)

    await expect(telaReserva.erro).toBeVisible()
    expect(await api.situacao(reserva.id)).toBe('ATIVA')
  })
}
```

A lista é uma constante com nome e o laço só registra o teste. Se uma linha pede preparo ou conferência diferente, ela sai da tabela. Caso com regra `INV-…` não usa tabela.
