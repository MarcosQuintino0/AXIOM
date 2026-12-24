# Escolher e escrever os casos

## Escolher

Para cada regra, pergunte: **qual erro plausível de um desenvolvedor quebraria isto e o usuário sentiria?** Um caso existe para acusar um erro assim. Se dois casos acusam os mesmos erros, fique com um.

Percorra a lista e use só o que se aplica:

- **Caminho principal** até o efeito final, relido depois de recarregar ou por outra via.
- **Limites**: o último valor aceito e o primeiro recusado, dos dois lados. Texto com espaços nas pontas quando a regra fala em tamanho.
- **Recusas**: a mensagem aparece, nada foi gravado e o que foi digitado continua lá.
- **Permissão e estado**: quem pode e quem não pode; ação indisponível fora do estado certo.
- **Cálculo**: valores desiguais e quantidades maiores que 1, com o esperado calculado por você a partir da regra. Dados redondos ou iguais escondem erro.
- **Listas**: filtro com itens que entram e itens que ficam de fora, ordem com três valores distintos, borda de data, troca de página.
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

- **Título**: condição e efeito, com o ID no fim. Quem lê só o título sabe o que quebrou.
- **Tamanho**: 5 a 20 linhas. Preparo na fixture, ação na tela, conferência no teste. Sem comentário que repete o código.
- **Telas** (`src/telas/*.tela.ts`): só localizadores e ações. A conferência fica visível no teste.
- **Localizador**: papel e nome acessível, depois rótulo, depois texto. Dentro de linha ou cartão, filtre pelo dado do teste. Nunca classe, posição, `id` ou estrutura de HTML. Sem nome acessível, use o localizador mais estável e anote a falta.
- **Valor ao lado de um rótulo**: localize a linha, o grupo ou o cartão e confira o valor nele. Sem recipiente com nome, procure o texto inteiro: ``getByText(`Total: ${valor}`)``. Achar só o rótulo quebra quando o valor muda de elemento.
- **Textos**: só exija o texto exato quando a regra o define. Senão, confira que o alerta aparece e fala do assunto.
- **Espera**: pela condição que o usuário vê. Antes da primeira ação, espere o último dado que a tela carrega. Nunca tempo fixo.
- **Dados**: cada teste cria os seus pela API, com nome único, e registra a limpeza logo depois de criar. Crie só a quantidade que a regra pede e, se forem muitos, em paralelo. Nunca conte com registro fixo, ordem da lista ou total geral. Listas compartilhadas são filtradas pelo dado do teste.
- **Limpeza**: exclua o que criou, pelo ID que a criação devolveu e não pelo nome. O que não dá para excluir vai ao estado final do sistema (concluído, cancelado, inativo), sem reservar estoque nem ficar em andamento. Depois da suíte, confira se sobrou algo.
- **Conferência de gravação**: releia por outra via (API ou tela recarregada). O aviso de sucesso sozinho não prova nada.
- **Conferência de ausência**: primeiro prove que a tela terminou de carregar, depois que o item não está.
- **Esperado**: constante ou conta feita a partir da regra e dos dados que você criou. Nunca lido da própria tela.
- **Limites da mesma regra**: um `test` por valor, com título próprio e uma função de apoio para o que se repete. Sem laço.
- **Datas**: fixe o relógio com `page.clock` quando o resultado depender de hoje. Pense no fuso.
- **Arquivo**: um assunto por spec, em `tests/ASSUNTO/nome.spec.ts`, até 200 linhas.
