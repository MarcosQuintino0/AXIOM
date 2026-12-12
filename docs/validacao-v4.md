# Validação V4 de investigação funcional

Avaliação de 12 de dezembro de 2026. Uso recomendado com revisão de um analista. A versão de referência é 92b4f4e. As aplicações, os conjuntos de avaliação, o gabarito e as evidências completas continuam em pastas locais separadas do produto. V4 identifica a campanha.

## Investigações cegas

O laboratório entregou uma missão e um cliente restrito por sessão nova. O subagente GPT-6.2 Sol com esforço alto pôde usar o guia e as fontes permitidas no seu perfil. O operador congelou os relatos, reexecutou os experimentos nas duas variantes e avaliou cada divergência. Um segundo agente examinou os pares de revisões reais e duas missões. O isolamento é por protocolo e a revisão independente foi parcial.

| Medida | Referência | Com mapa e crítico |
| --- | ---: | ---: |
| Alvos exatos em três missões pareadas | 2 | 3 |
| Famílias reconhecidas | 3 | 3 |
| Experimentos | 33 | 42 |
| Erros técnicos | 3 | 0 |
| Asserções sem resultado | 44 de 197 | 35 de 215 |
| Tempo somado dos agentes | 755 s | 1.046 s |
| Tokens incluindo entrada em cache | 2.922.533 | 3.661.313 |
| Entrada nova mais saída | 144.677 | 178.945 |

O único ganho foi a reprodução exata de um sintoma da família já reconhecida. O teste binomial pareado bilateral dá p = 1. O custo adicional em tokens foi de 25,3%. A amostra não estabelece superioridade. A comparação foi feita antes dos ajustes de resumo compacto, recuperação de evidências e combinações.

A primeira etapa avaliou 14 sessões válidas. Uma sessão piloto foi descartada após mudança da aplicação. As seis estratégias, de instrução simples até equipe de três agentes, encontraram o mesmo alvo em um bloco adicional. A equipe de três consumiu 3,3 vezes os tokens da instrução simples. Os dois controles revelaram comportamentos adicionais reproduzíveis. Um controle é uma referência para um problema específico e pode conter outros defeitos.

Houve 11 acertos em 12 oportunidades de detectar quatro alvos distintos. Foram 20 relatos reproduzidos considerando repetições, nenhum falso confirmado e um inconclusivo. As 14 sessões somaram 115 experimentos, 626 asserções planejadas e 12.308.523 tokens. A precisão depende do julgamento dos relatos. A repetição de alvos impede interpretar esses números como amostras independentes.

## Suítes automáticas

- Cem variantes sintéticas, repetidas três vezes por estratégia. A primeira tentativa perdeu 40 pares por preparo. A segunda detectou 94 dos 100. Com triagem visual, a terceira detectou os 100. São testes reaplicados com mecanismos comuns.
- Setenta pares de revisões de três bibliotecas reais. As duas ampliações passaram de 1 para 3 e 5 sinais diretos. Incluindo sinais relacionados, os totais foram 2, 7 e 10. Nos 20 casos reservados, houve um sinal relacionado e nenhum direto. A rodada final teve 7.281 comparações válidas e 457 sem resposta comparável. Os resultados não medem investigação autônoma de aplicações completas.
- Testes de mutação passaram de 3 para 8 alterações detectadas entre 9 elegíveis. Foram excluídas uma alteração equivalente e outra inválida.
- A [consulta de combinações](cobertura.md) projetou 133 de 135 pares de opções em 13 linhas contra 75 variando um fator por vez. É uma medida de planejamento e ainda exige evidências de execução.

## Par adicional com o planejador

Duas sessões novas receberam a mesma aplicação e cinco experimentos cada uma em um cenário ausente da primeira etapa. O perfil compacto não detectou o alvo. O agente instruído a usar a matriz detectou e reproduziu o defeito em duas interfaces, com contraste nas duas versões. O consumo passou de 722.967 para 650.065 tokens totais e de 52.503 para 67.793 tokens de entrada nova mais saída. O tempo passou de 176 s para 192 s. Uma ocorrência sinalizada pelo filtro de escopo foi revisada manualmente e correspondia ao nome de uma captura da aplicação. O resultado se refere a um par e inclui a instrução de usar a ferramenta.

As duas etapas somaram 16 missões válidas, 125 experimentos, 687 asserções planejadas e 13.681.555 tokens. O piloto excluído e os agentes de desenvolvimento e de avaliação são contabilizados à parte. O resultado acumulado mistura diferentes versões e orçamentos.

## Decisão

Para promover uma versão como excelente, a avaliação local propõe ao menos 100 famílias em cinco sistemas, dez controles, três investigações independentes por alvo, revisão independente e uma versão fixa. As metas incluem detecção de 90% no geral, 85% no histórico e 100% dos críticos, precisão e reprodução de 98%, até 2% inconclusivos e 90% em estabilidade e transferência. A amostra está abaixo desses critérios. Reserve novas famílias antes de alterar a estratégia. Não recicle casos conhecidos como inéditos.
