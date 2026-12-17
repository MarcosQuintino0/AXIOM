# 0011 · Conferir o reteste antes de reutilizar uma correção

Estado · Proposta · 2026-12-17

## Contexto

O ciclo local guarda o relato, o parecer, o chamado e cada tentativa de reteste. Em uma reprodução sintética, trocar o seletor no arquivo de passos da verificação depois do reteste preservou o resultado registrado. A geração de uma regressão ainda foi aceita. Quem leu o arquivo alterado viu uma comparação diferente da que sustentava a conclusão.

## Decisão

Ao reutilizar uma correção na automação, na seleção de regressões e nas notas, conferir a cadeia do achado até a comparação aprovada. Verificar a versão e o destino, a revisão do relatório, as preparações declaradas, os arquivos de passos e resultados e a correspondência da asserção com a falha original. Preservar o histórico na sessão que produziu as provas. Não gravar o estado de correção na regra do produto.

Manter as consultas assistidas de critério sob autorização própria. Um critério aprovado estabelece a expectativa. O reteste vincula a comparação a uma tentativa. Uma decisão de entrega também requer conferir que a instalação e a massa correspondem ao pedido.

## Consequências

Uma indicação histórica de correção pode continuar legível e ter provas insuficientes para uso atual. Pedir novas evidências sem reescrever a tentativa antiga. Uma nova rodada pode confirmar, contradizer ou deixar em aberto a hipótese.

O operador ainda responde pela origem dos dados, pela identidade da instalação, pelo isolamento de quem revisou e pela equivalência das condições de negócio. Os resumos locais ajudam a detectar divergências acidentais. Não autenticam o autor nem comprovam a versão servida. Se o custo das conferências crescer, medir antes de propor uma projeção adicional.
