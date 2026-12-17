# Piloto de conhecimento por tarefa

Em 14/12/2026, usamos a base de código 9b9f901 com as mudanças locais do
piloto. O [teste executável](../../tests/unit/knowledge-pilot.test.ts) contém
apenas dados sintéticos. É uma avaliação de preparação e recuperação de
referências. As instruções das skills não foram executadas por um modelo
independente neste teste.

## Como repetir

```sh
node --import tsx --test tests/unit/knowledge-pilot.test.ts tests/unit/onboarding.test.ts
```

A seleção foi definida antes da execução. São quatro situações por produto,
a versão 4.8 e o mesmo dia de consulta. Os dois primeiros produtos têm o
mesmo identificador em organizações distintas. O terceiro pertence à mesma
organização do primeiro. A aplicação passa por prévia e sincronização.
A comparação alterna a ordem da consulta híbrida anterior e da consulta
por tarefa sobre os mesmos registros com os limites padrão.

## Resultado observado

| Pergunta | Vendas | Assinaturas | Agenda | Ação esperada e observada |
| --- | --- | --- | --- | --- |
| Regra direta | Cancelar venda | Cancelar assinatura | Cancelar consulta | Planejar cenários |
| Exceção | Faturada | Pago | Fila | Conferir efeitos observáveis |
| Divergência | Comissão | Carência | Tolerância | Resolver o conflito antes de decidir |
| Só implementação | Vendedor | Mensalidade | Paciente | Confirmar a expectativa |

- A ação indicada coincidiu com o esperado em 12 de 12 situações. Nenhuma citação pertencia a outro produto. O conjunto de referências retornado foi o mesmo nas duas consultas.
- Nos nove casos com uma fonte preferencial, as duas consultas colocaram essa fonte em primeiro lugar. Nas três divergências o novo desempate apresentou a regra antes do documento e manteve o conflito explícito. Não se escolheu uma fonte vencedora.
- O tamanho do campo de contexto permaneceu igual por consulta. A resposta completa inclui diagnósticos adicionais. Não medimos custo ou tokens de modelo, falsos positivos de investigação nem tempo para resolver uma missão.
- A primeira versão permitia que a consulta usasse evidência de uma revisão anterior após mudança no cadastro. A revisão independente identificou o problema. A mesma chamada que sugeria planejar com a revisão r3 passou a exigir nova sincronização para r4.

## Decisão

O piloto local está disponível para uso assistido. A medição é insuficiente
para substituir a busca atual ou expandir conectores. A próxima comparação
deve incluir execução sem a base, consulta clássica e seleção por tarefa,
com os mesmos limites de tempo e modelo. Reservar outras jornadas e ocultar
as respostas esperadas do executor. Separar o avaliador do autor e contar
testes úteis, perda crítica, expectativa incorreta, tempo e custo.
As missões cegas de descoberta continuam sem acesso à memória persistente.
