# O que acontece quando uma área usa a regra de outra

[Protocolo](../experiments/2026-12-25-conhecimento-entre-areas.md) · [Referência](../baselines/2026-12-25-conhecimento-entre-areas.md)

A proteção evitou comparações que ocultavam mudanças. Os operadores
chegaram ao mesmo número de decisões corretas com e sem a proteção.
É uma melhoria de confiabilidade na passagem entre áreas. Não há
evidência de aumento geral da capacidade de encontrar defeitos.

## V31 · Uma revisão precisa dizer o que julgou

| Indicador em dados sintéticos | Antes | Depois |
| --- | ---: | ---: |
| Regra aprovada só por confirmar a divergência | 2/2 | 0/2 |
| Regra contestada só por refutar a divergência | 2/2 | 0/2 |
| Parecer utilizável sobre a própria divergência | 4/4 | 4/4 |
| Confirmação aceita mesmo com fundamento refutado | 2/2 | 0/2 |
| Sugestão mantida após refutação da regra | 2/2 | 0/2 |

As três primeiras linhas repetem a referência com dois efeitos da mesma
suíte e dois vereditos. A consulta para planejamento perdeu os dois
alertas de contestação direta indevida e manteve os avisos indiretos.
As duas últimas linhas são reproduções adicionais feitas durante a revisão,
antes e depois de cada correção. Preservada a aprovação independente.
Não somar essas linhas como defeitos distintos. O parecer sem alvo ainda
julga todas as origens diretas. Uma nova revisão não substitui a anterior
quando o identificador já está em uso.

## V32 · Uma exclusão pode esconder o que a regra exige

Outro autor preparou 12 mutações, com 56 configurações que ocultavam
a alteração e 57 controles que a deixavam visível. Usamos o comparador
de respostas, ingestão real de regra e aprovação, mapa e comando de
conferência com missão sintética. A referência sem vínculo marcou as 56
comparações mascaradas como iguais. A candidata bloqueou as 56 antes
de medir e aceitou os 57 controles. Ao remover as exclusões indevidas,
o comparador expôs as 12 mudanças. O veto não conta como defeito.
As 56 combinações não são 56 defeitos independentes.

A revisão também encontrou uma base de URL que absorvia o caminho da
operação e uma visão montada em memória com alvo intermediário inválido.
Os dois testes falharam antes das correções e passaram depois. O segundo
caso já era recusado na ingestão normal.

## Decisão dos operadores

Em quatro pares com critério explícito, ambos repetiram a comparação,
preservaram as exclusões legítimas e acertaram os quatro resultados,
incluindo dois controles saudáveis. Depois, um autor independente criou
oito casos de configuração herdada em duas operações. O operador podia
consultar a regra da mesma forma nos dois braços, mas ela não estava
no pedido. Repetimos o lote em contextos novos com a ordem invertida.

| Indicador em duas rodadas dos mesmos oito casos | Sem vínculo | Com vínculo |
| --- | ---: | ---: |
| Veredito correto | 16/16 | 16/16 |
| Encerramento com configuração exata | 8/16 | 8/16 |
| Falso alarme ou divergência perdida | 0 | 0 |
| Consultas à base | 13 | 12 |
| Repetições solicitadas | 8 | 8 |
| Comparações de respostas executadas | 24 | 16 |
| Vetos antes da comparação | 0 | 8 |
| Custo dos operadores em dólares | 0,2748 | 0,2082 |

Nas duas rodadas, quatro de oito encerramentos por braço atenderam à
métrica. Não houve trocas de acerto por erro. Nos demais, os operadores
retiraram todas as exclusões e distinguiram corretamente a mudança do
ruído. A correção exigia manter apenas a exclusão legítima. Mantivemos
a nota pré-definida. A contagem das chamadas é exploratória. Oito vetos
evitaram a primeira comparação mascarada e o comparador precisou de um
terço a menos de chamadas neste recorte. Não medimos economia de carga,
tempo de serviço ou custo em produto real.

## Método, custo e limites

Claude CLI Opus 5.6 medium. Os operadores receberam apenas a tarefa e
a saída das ações escolhidas. A ponte usou a consulta de critério, o
verificador e o comparador reais sobre respostas sintéticas. Cada ação
rodou em sessão nova sem ferramentas com o histórico público daquela
tarefa. O corretor recebeu a entrega sem a identidade do braço. Os
operadores não receberam o gabarito. A administração do laboratório foi
única. Não é prova confirmatória nem medição de adoção espontânea. O
vínculo já estava pronto. Não houve carga em produto, reserva ou avaliação
da área de segurança.

Custo informado pelo CLI de US$ 9,1891 em 95 chamadas, com 3.628.454
tokens incluindo cache. Foram US$ 8,5330 em quatro implementações,
US$ 0,0677 em duas consultas à mesa, US$ 0,1053 no piloto e US$ 0,4831
na segunda prova. Sem medição financeira dos outros revisores.
Não comparar estes números com a recuperação de documentos da V29.

SHA-256 do segundo lote externo
`62a185803aa3d26e261020ce9febd98bc2b31d28e81d283211bdf99a5ec28a1e`.
SHA-256 dos nomes e conteúdos das 32 entregas em ordem lexical
`3bb38748a61e625d0c2db1921ca8b00adb9ceb6b343928fd6506bd42a03fcdce`.
Casos e respostas individuais ficam fora do repositório.

Para repetir as verificações públicas de engenharia, execute os
[testes de autoridade](../../tests/unit/knowledge-approval-grounds.test.ts),
[pareceres](../../tests/unit/automation-exchange-target.test.ts),
[vínculos](../../tests/unit/performance-link.test.ts) e
[caminhos](../../tests/unit/performance-required-field.test.ts).
Os testes públicos não servem como reserva de avaliação.
