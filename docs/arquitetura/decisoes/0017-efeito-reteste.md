# 0017 · Comprovar o efeito de uma operação no reteste

Estado · Proposta · 2026-12-18

## Contexto

Uma tela pode mostrar o valor esperado porque ele já existia ou porque outra operação o gravou. Repetir apenas a leitura não resolve essa dúvida. Consultar diretamente uma base escolhida pelo executor ampliaria o acesso concedido pela missão.

## Decisão

Quando a conclusão depende de uma transição, a missão declara o alvo, o estado anterior, o esperado, os itens protegidos e a fonte em `retestEffects`. A aplicação que já tem uma leitura autorizada fornece um observador ao reteste. O arquivo de missão não executa código nem concede acesso a novos recursos.

O reteste envolve a preparação e a verificação com duas leituras. Reproduz os eventos novos e compara os estados. Registra a referência à regra no início da tentativa e sela uma projeção com identificadores e valores substituídos por resumos SHA-256 com um valor aleatório por tentativa. Cada reutilização confere a regra vigente e refaz a comparação.

## Consequências

É possível testar a mesma decisão com um adaptador de API, arquivos ou banco. A origem, a completude do histórico, a correlação com a operação real e a autorização de leitura continuam sob responsabilidade do integrador. Os resumos protegem contra alteração acidental e permitem verificar igualdade. Valores previsíveis ainda podem ser inferidos. O material continua privado.

Sem regra declarada, o reteste conserva o escopo da comparação original. Com regra e sem observador, o resultado é inconclusivo. O suporte inicial é programático. Rever o formato antes de aceitar outras formas de observação ou múltiplas operações simultâneas.
