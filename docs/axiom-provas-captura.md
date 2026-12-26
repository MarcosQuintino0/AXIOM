# Gravação dos testes do Mercado Demo

Quando as provas estão ligadas, cada caso executado em uma investigação do Mercado Demo passa pela tela de vendas. A gravação mostra o teste do chamado, com os cliques que enviaram as ações. Ela não mostra o painel da AXIOM.

## O que fica gravado

- **Vídeo WebM**, 1280 por 720. O ponteiro, o destaque do campo e a legenda mostram cada ação, com pausas para leitura.
- **Imagens PNG** de cada passo: formulário preenchido, resposta do sistema e registros depois da ação. A última traz o esperado e o observado.
- **Registro dos passos** em JSON, com os pedidos e respostas da API local e os registros da venda antes e depois.

A legenda escura no topo é da AXIOM. Abaixo dela está a tela do produto fictício. Ela fica no topo porque os controles do vídeo cobrem a parte de baixo.

## Como ler a legenda

- **Execução 1** é a primeira execução do caso. **Repetição · execução 2 · dados novos**, em destaque, é outra execução real, feita depois de uma falha.
- **O sistema respondeu aos 2 pedidos** aparece logo após o clique. Nesse quadro os registros ainda são os de antes. O quadro seguinte mostra os registros atualizados.
- **1 movimento de −R$ 150** é um lançamento no saldo da venda. O teste não verifica se o dinheiro chegou ao cliente, e a legenda informa isso.
- O quadro final traz o esperado, o observado e quantos cancelamentos foram enviados ao mesmo tempo. O campo da tela já voltou para 1.

## Como a ação acontece

1. O motor anota a intenção e entrega o passo à gravação.
2. O navegador abre a tela, preenche o formulário e clica uma vez.
3. A tela envia os pedidos à API local. Em um cancelamento simultâneo, um clique envia todos os pedidos. O servidor espera todos chegarem e só então aplica o lote.
4. O laboratório responde. O navegador clica para reler os registros e mostra o que ficou gravado.

O lote é aplicado uma única vez. Se o navegador cair, travar ou passar do limite, o motor segue sem ele e a prova informa a lacuna. A ação não é enviada de novo.

Quando um caso falha, o motor já repete o teste com dados novos. Essa segunda execução também é gravada e a legenda informa que é a repetição.

As buscas e os filtros do cenário são refeitos na tela no final, porque só leem dados.

## Só as vendas do próprio teste

A base do laboratório é usada por várias investigações. A gravação mostra apenas as vendas que têm recibo da própria execução, inclusive depois de uma retomada.

- A lista de vendas abre vazia. Ela só mostra resultados depois de uma busca ou de um filtro.
- O teste recebe a resposta completa do sistema, sem corte. Na tela, no vídeo, no registro e na prova, as vendas de fora aparecem só como quantidade, por exemplo **Vendas de fora deste teste, sem detalhes na gravação: 2**. Essa linha é da AXIOM.
- Quando isso acontece, a prova traz uma lacuna.
- Se a busca refeita na tela trouxer um resultado diferente do que o teste recebeu, a prova também avisa.
- A página de uma venda de fora não abre.

## Proteções

- O servidor existe só durante a execução, em `127.0.0.1` e em porta sorteada. Ele responde apenas ao navegador da gravação.
- Cada passo tem um código de uso único. A API recusa pedido de outra origem, repetido, fora do passo ou com valores diferentes dos previstos.
- O navegador não acessa nenhum outro endereço.
- O registro guarda uma lista fechada de campos. Chaves de operação, códigos de acesso e cabeçalhos ficam de fora.
- Texto com aparência de senha, chave, endereço, e-mail, cartão, CPF, CNPJ ou pasta do computador vira `[texto ocultado]`, inclusive enquanto é digitado na tela. O laboratório recebe o texto original e a prova informa que houve ocultação.

## Limites

- A gravação serve só ao Mercado Demo. Ela não abre produtos reais.
- Cada caso tem até 150 segundos de gravação. Depois disso, o teste continua sem imagem.
- Depois da primeira falha da tela, os passos seguintes do caso ficam sem imagem.
- A tela mostra até 4 buscas por caso e até 6 pedidos simultâneos por clique.
- Em tela de celular, a legenda fica pequena. Use a tela cheia ou leia os passos.
- A posição de cada passo no vídeo é aproximada.
- A gravação aumenta a duração do teste. O caso do estorno em dobro, com dois passos, levou cerca de 22 segundos.
- O vídeo precisa do codificador instalado com o Chromium do Playwright. Sem ele, ficam as imagens.
- Gravações com `schema: 1` no registro dos passos são anteriores a esse isolamento e podem mostrar vendas de outros testes. Refaça o teste antes de enviar essas mídias a alguém.
- A ocultação reconhece formatos conhecidos. Use somente dados sintéticos nos testes.

## Validar

```sh
node --import tsx --test tests/unit/axiom-proofs-captura.test.ts
node --import tsx --test tests/browser/axiom-proofs-captura.test.ts
node --import tsx --test tests/unit/axiom-proofs-isolamento.test.ts
node --import tsx --test tests/browser/axiom-proofs-isolamento.test.ts
```
