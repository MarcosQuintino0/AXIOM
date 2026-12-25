# 2026-12-25-descoberta-por-operacao · Descoberta de campos por operação

## Protocolo anterior à implementação

Referência `7dbe3cf3071f8d987e57571f6bbf8a7c6896ea79`. Mesma branch a
pedido do proprietário. V32 verifica apenas um campo por vínculo e pede
correção genérica. Objetivo de V33 e V34 é resolver todos os campos
aprovados para a operação com uma concessão explícita por missão e
orientar a correção mínima de exclusões sem expor informação adicional.

- Desenvolvimento com cenários sintéticos, uma e várias regras, variação
  de ordem, ruído, fonte revogada, mapa parcial, operação vizinha, endereço
  ambíguo e pedido não autorizado. Nenhum serviço ou produto real.
- Avaliação de transferência fora desses exemplos com no mínimo três
  famílias públicas independentes de respostas JSON. Fixar as fontes e o
  critério de amostragem antes de medir. Usar as formas publicadas como
  dados, com regras de teste construídas separadamente antes de selecionar
  o que mudar. Não inferir regras de negócio reais. Separar a decisão
  sobre exclusões da comprovação da diferença pelo comparador.
- Mesmo mapa, respostas, operação e permissões de leitura em três braços.
  V32 com um único vínculo predefinido sem saber a alteração, V32 completa
  com vínculo individual por campo e candidata sem indicar campos. Medir
  também o comparador sem vínculo. Exigir pelo menos o dobro da cobertura
  do vínculo único, paridade com a verificação manual completa, nenhuma
  perda por caso, nenhum veto em controle legítimo e redução de pelo
  menos metade das configurações manuais de vínculo. Relatar lacunas.
- Para a sugestão, manter todas as exclusões legítimas já presentes,
  retirar somente as que encobrem o campo. Comparar entrega do operador
  com veto genérico e com ajuda em missões novas, mesma configuração
  inicial, modelo e limite de tentativas. Medir veredito e configuração
  exata, sem somar repetições como casos. Não transformar veto em achado.
  Nenhuma alegação de ganho de decisão sem melhora nos pares sem perda.
- Seis ciclos, duas horas, até US$ 38 e oito milhões de tokens no Claude,
  até 48 missões de operador, sem uso de reserva, cliente ou segurança.
  Critérios de parada são os limites ou os ganhos verificados. Descartar
  generalização que amplie a autoridade ou introduza regressão. Medir
  antes de consolidar. Registrar separadamente os custos não medidos.

## Recorte congelado antes da prova

Um autor independente extraiu 12 objetos de quatro famílias públicas,
três por família, com três campos a comparar e um vizinho por objeto.
Amostra SHA-256 `a1e14eb5aef935b256d525a8279f0906bb8dc24a584d89c9e1e1fcc278b290be`.
Cobrir uma alteração por campo sem escolha posterior. No controle V32
fixar o primeiro campo de cada operação para o vínculo único. Testar os
outros vínculos com o mesmo arquivo. Operadores recebem só o retorno de
conferência e o arquivo de exclusões, sem respostas de serviço nem
gabarito. Usar um par por operação em duas rodadas com ordem alternada,
cada braço com uma proposta de correção antes de revalidar. O objetivo
do operador é a configuração, sem avaliar o diagnóstico do produto.

## Hipótese adicional da mesa para V35

Quando ambas as respostas omitem um campo de comparação a igualdade
não comprova cobertura. No novo modo por operação, exigir evidência
observável para aceitar equivalência. Não atribuir um defeito à ausência
nem esconder diferenças legítimas. Usar a mesma amostra com remoção do
campo nos dois lados, originais intactos e remoção em apenas um lado.
Separar valores nulos, ausência, coleção vazia e variantes HTTP.
Exigir detecção de todas as lacunas nos pares idênticos, preservação de
diferenças e nenhum veto nos controles desta amostra. Não alterar a V32.

## Controles adicionais depois da primeira medição

Em uma quinta família escolhida por outro avaliador após a implementação,
repetir os mesmos três testes com o material congelado, sem ajustar rotas
ou campos no código. SHA-256 da amostra externa
`ae4b7f095de962f4d9473213224a1a1beb5597bbfa87f91150307e8b425abeca`.
Manter esse resultado separado da amostra inicial. Em serviço local
temporário, verificar a recusa por falta de observação, a preservação de
divergências e a impossibilidade de confundir IDs de tentativas.
A mesa pediu medir o custo da descoberta em 10, 100 e 500 regras da
mesma operação. V36 pode reutilizar índices por consulta somente se
houver paridade de respostas por caso e redução na mediana com 500
regras. Não manter cache entre consultas. Rejeitar cobertura quando uma
fonte concedida ficar indisponível. Especificar o alcance quando uma
fonte ainda não tiver registros. A medição não avalia throughput de API.
