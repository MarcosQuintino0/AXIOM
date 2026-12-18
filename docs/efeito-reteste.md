# Conferir o efeito de uma correção

Imagine que a tela mostre um documento como finalizado. Para provar que esta tentativa o finalizou, confira se ele estava em edição, se a alteração veio da operação pedida e se os demais documentos protegidos permaneceram iguais.

## Como declarar a regra

Na missão privada, declare antes do reteste os identificadores que uma fonte autorizada consegue observar. Use somente dados sintéticos.

```json
{
  "retestEffects": {
    "F1": {
      "source": "historico-autorizado",
      "target": "documento",
      "from": "edicao",
      "to": "finalizado",
      "protected": ["modelo"]
    }
  }
}
```

## Como obter as leituras

Uma integração local em TypeScript chama `lifecycle({ ...ctx, effectObserver: observer }, 'retest', 'F1', input)`. O observador faz parte do contexto fornecido pelo integrador. O JSON da missão não carrega funções. A CLI sem esse adaptador retorna uma tentativa inconclusiva quando existe regra para o achado.

O observador informa `operation`, a referência única prevista para a tentativa, e implementa `observe({ finding, version, phase })`. Leia a instância correta em modo somente leitura, antes da preparação (`before`) e depois da verificação (`after`). Use em cada leitura uma visão consistente com a origem `source`, a lista `states` de pares `key` e `value` e o histórico ordenado `events` de itens com `key`, `before`, `after` e `operation`. Todos os campos dos itens são textos. Inclua exatamente os objetos declarados e seu histórico. Uma fonte sem correlação confiável não permite afirmar autoria.

## Quando aceitar

Ao usar `retestEffects`, declare cada achado que precisa de reteste. Um identificador ausente bloqueia a operação. O alvo já deve existir antes da preparação. A janela inclui a preparação e a verificação, e todos os eventos novos precisam pertencer à mesma operação. Cada leitura tem 30 segundos e recebe um `signal` para cancelamento. O integrador precisa respeitá-lo. Aceitam-se até 10.000 estados e 10.000 eventos por leitura e textos de até 512 caracteres.

A atribuição é declarada pelo integrador (`host-declared`). O observador precisa obter o identificador real da operação e ler uma fonte independente. Rotular os eventos por conta própria invalida a conclusão. A ferramenta não injeta identificadores no produto nem autentica o serviço de origem.

A comparação original precisa passar. O histórico anterior deve permanecer intacto. As mudanças novas devem pertencer à operação pedida, explicar o estado final e preservar cada objeto protegido mesmo durante a operação. Regravar o mesmo valor pode ser válido. Evidência ausente, contraditória ou insuficiente impede aprovar a correção.

A suíte, a geração de testes e as notas de versão reavaliam a prova. Uma regra alterada ou retirada exige outra tentativa para aquele recibo. Sem regra declarada desde o início, a comparação continua limitada às observações do plano. Mantenha as provas na área privada de QA. Consulte o [ADR 0017](arquitetura/decisoes/0017-efeito-reteste.md) para os limites do observador.

## O que chega às notas de versão

Cada correção traz em `retest` a versão conferida, o resumo SHA-256 do resultado da verificação e o escopo. `original-comparison` cobre apenas a comparação original. `observed-transition` exige também a prova da transição e registra a origem declarada pelo integrador. O autor ainda precisa conferir se o texto editorial respeita esse limite.
