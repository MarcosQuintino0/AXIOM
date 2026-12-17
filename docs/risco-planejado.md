# Levar um risco do planejamento para a investigação

Uma equipe planejou conferir um efeito em uma operação. Outra equipe vai executar o teste em uma missão da mesma entrega. Compartilhe a referência a um risco, preservando a descrição original e as permissões da área privada. Um risco indica o que examinar. A comprovação depende de uma execução e de revisão próprias.

## Preparar as duas missões

1. O operador autoriza a área privada, a entrega, as fontes, as duas missões e as operações de leitura ou gravação. Não use em avaliação cega. A declaração em arquivo não substitui autorização. Mantenha o acervo fisicamente fora do espaço de uma avaliação cega.
2. Na criação de cada missão, declare `authorized: true`, `blind: false` e a mesma `mapDelivery` completa do [mapa](mapa-cobertura.md). Use as condições do [laboratório autorizado](laboratorio.md). Não altere uma missão existente para torná-la elegível.
3. Inicialize as sessões pelo fluxo normal. Na produtora, registre o risco com `plan`. Confira identificador, título, justificativa e dependências. Escolha um critério correspondente com autoridade aprovada. Confirme a ligação pela leitura da fonte. Um título parecido é insuficiente.
4. Use o catálogo revisado e o pedido da [consulta por critério](mapa-cobertura.md#consultar-um-critério). O pedido, a concessão e o catálogo ficam em arquivos separados sob a raiz privada. A raiz é a pasta comum de QA, não o código do produto.
5. Cada referência de sessão contém `path` relativo à raiz e os valores de `id` e `missionHash` do estado autorizado em `.qa/state.json`, nos campos `session` e `missionHash`. Substitua os marcadores abaixo. Use identificadores de operador sem informações pessoais. O campo `actor` é uma declaração do operador. O comando não autentica a pessoa nem verifica delegação de autoridade. Isole fisicamente a raiz e conceda acesso apenas a quem pode ler as sessões envolvidas.

## Conferir o texto registrado

Em `plan`, o motivo (`reason`) admite até 4.096 unidades UTF-16. O título, a área e a fonte admitem 400 cada. A contagem ocorre após o mascaramento de dados sensíveis e a remoção de espaços nas extremidades. Um emoji pode ocupar duas unidades. Esses limites valem para os campos do risco e não alteram os campos internos de um fluxo.

Se um risco informado ultrapassar o limite, resuma o campo indicado preservando a condição e o efeito esperado. Reenvie a lista inteira. O comando recusa o lote antes de registrar riscos parciais. Confira também as sugestões automáticas omitidas. O comando considera os primeiros 12 critérios e os primeiros 16 riscos de impacto. As posições seguintes ficam fora da leitura mesmo quando um texto longo foi omitido. Os totais em `omitted.criteria` e `omitted.impact` já incluem os itens omitidos por tamanho. Quando houver algum, `omitted.oversized` detalha essa parcela por origem. Consulte o critério ou a análise original para preparar um resumo manual. Se nenhuma sugestão couber, informe um risco justificado diretamente.

Antes de compartilhar, releia o risco na sessão de origem. Confira inclusive a parte final da justificativa. Uma declaração repetida com o mesmo título e área preserva o primeiro registro. Sessões anteriores continuam legíveis, mas um trecho cortado antes da atualização só pode ser recuperado na fonte original. Nessa situação, faça um novo planejamento em outra missão e revise a referência.

## Conferir e gravar

Exemplo de `gravar.json` fornecido pelo operador.

```json
{
  "schema": 1,
  "blind": false,
  "access": "record",
  "actor": "qa1",
  "producer": {
    "path": "planejamento",
    "session": "ID_DA_SESSAO",
    "missionHash": "HASH_DA_MISSAO"
  },
  "risk": "R1"
}
```

```sh
node src/cli.mjs --root PASTA product-map plan-preview catalogo.json pedido.json gravar.json
node src/cli.mjs --root PASTA product-map plan-record catalogo.json pedido.json gravar.json TOKEN
```

A prévia não grava. Confira o risco na sessão original, o critério, a revisão e a entrega no pedido e o resultado de `criterion`. Somente com autorização de escrita, substitua `TOKEN` pelo valor da prévia conferida. O token identifica a prévia e não dá permissão. Se o inventário depender de diretórios externos, repita as concessões `apelido=pasta-absoluta` ao final de cada comando.

Guarde a chave e o recibo na área privada. Se houver interrupção, confira as origens antes de repetir. A gravação confere novamente o risco antes de confirmar a transação. A sessão em disco pode mudar após essa conferência. Uma repetição idêntica devolve o mesmo recibo. Em conflito ou mudança de revisão, preserve o registro anterior e confira a diferença antes de tentar de novo. Nunca altere o risco nem o resultado apenas para obter um recibo.

## Consultar na missão consumidora

Em `ler.json`, use `access` igual a `read`, mantenha a referência da produtora e identifique a consumidora. Não informe `risk`.

```json
{
  "schema": 1,
  "blind": false,
  "access": "read",
  "actor": "qa2",
  "producer": {
    "path": "planejamento",
    "session": "ID_DA_SESSAO",
    "missionHash": "HASH_DA_MISSAO"
  },
  "consumer": {
    "path": "investigacao",
    "session": "OUTRA_SESSAO",
    "missionHash": "OUTRO_HASH"
  }
}
```

```sh
node src/cli.mjs --root PASTA product-map plans catalogo.json pedido.json ler.json
```

Leia `plans` como referências ao plano da produtora. O identificador R1 de uma sessão não identifica automaticamente o R1 de outra. Abra somente o risco concedido na origem. Confronte a hipótese com a regra vigente e um controle independente. Registre a nova observação na própria sessão de investigação. Um risco já investigado pode continuar na lista. A lista não controla execução nem encerramento.

A contagem `stale` indica referências cujo risco não pôde ser confirmado no estado atual, por ausência, alteração ou identificador duplicado. A ordem dos campos não altera a referência. Uma resposta vazia não comprova ausência de risco. Se faltar acesso, houver divergência ou uma sessão estiver ocupada, registre a pendência e prossiga apenas com o material permitido. O fluxo anterior continua disponível sem a integração.

Para consultar ou gravar um vínculo, use uma data de referência que contemple a revisão mais recente daquela versão. A consulta de um critério ainda aceita uma visão histórica. Uma visão anterior à última revisão não permite compartilhar o plano. A prévia vale até a mudança do dia em UTC e depende das fontes permitidas e do conteúdo conferido.
