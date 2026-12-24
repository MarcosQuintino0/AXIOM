# 0070 · Performance de tela em ambiente local

Estado · Aceita · 2026-12-24

## Contexto

O [ADR 0067](0067-copia-descartavel.md) permitiu provar melhorias de API em uma cópia descartável. A tela só servia de evidência: poucas visitas não decidiam ganho. Para analisar telas de qualquer tecnologia é preciso medir o carregamento, comprovar que a tela continua igual e comparar versões do frontend.

Alternativas descartadas:

- k6 browser. Traz tempos da página, mas não a auditoria com divisão do tempo e pistas no código, exige outra ferramenta para conferir o comportamento e mistura carga com medida de uma pessoa.
- Simular a rede e o processador lentos por cálculo (o modo `simulate` do Lighthouse). A estimativa parte de um modelo e não do que aconteceu, e a marca de dados prontos não seria afetada como os outros números.
- Bloquear escritas pela interceptação de rotas do Playwright durante a medição. Ela desliga o cache do navegador, o que falsearia a volta à tela.

## Decisão

- O Lighthouse roda no Chrome ou Edge já instalado, com perfil vazio, conduzido pelo Playwright. A rede e o processador são reduzidos pelo próprio navegador.
- Uma trava de leitura no protocolo do navegador, que não mexe no cache, bloqueia toda escrita que a missão não lista. Se ela cair ou não conseguir julgar um pedido, a medição é perdida. A conferência de comportamento, fora da medida, usa a trava por interceptação.
- A mudança de frontend acontece em uma cópia descartável, fora das fontes e sem remoto Git, nos mesmos termos do ADR 0067: sem commit de entrega, push ou publicação, e a sugestão sai como diff. Nenhum outro limite muda.
- A medida e a comparação de tela só abrem ambiente local, sem carga.
- O veredito exige pares alternados, a original contra ela mesma, a medida escolhida antes, nenhuma outra medida pior e o mesmo comportamento. Sem `conferir` e `estados` no roteiro, o máximo é `promissor`; `estados` é dispensado quando a própria ferramenta observa que a tela não faz chamada de dados.
- São cinco pares. A comparação para no terceiro quando cada par ganha pelo menos 30% (ou quatro vezes o ruído), a original está estável e nenhuma outra medida piorou em dois deles. A regra é fixa antes dos pares. Uma piora que a regra de cinco pares recusaria aparece em quatro deles, logo em dois dos três primeiros: parar cedo não a esconde. Em 10.000 reamostragens por caso, o falso comprovado não mudou.
- `--ensaio` descarta ideias em poucos minutos e nunca comprova nem gera chamado. A prova completa não aproveita as medições dele.
- Tela e API juntas são medidas em quatro braços (hoje, só API, só tela, as duas). O total é sempre hoje contra as duas. Quando a tela usa uma rota que só existe na API alterada, o braço "só tela" não existe e a comparação tem três.

## Consequências

O ganho de tela passa a ter prova e a tela deixa de ser só evidência. O custo é o tempo: uma comparação leva de 15 a 40 minutos e a conjunta pode passar disso. O ruído medido no laboratório permite comprovar ganhos grandes; ganhos pequenos saem como `promissor`.

Limites: conexões WebSocket abertas dentro de um worker ficam fora da trava; login em outro domínio e tela alimentada por WebSocket não são medidos; o que salva dados não é conferido na tela; a máquina local não reproduz produção, rede real nem o aparelho do usuário. Rever se for preciso medir em ambiente compartilhado, o que hoje não é permitido.
