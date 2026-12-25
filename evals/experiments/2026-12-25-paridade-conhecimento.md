# 2026-12-25-paridade-conhecimento · A pesquisa ajuda a comprovar uma decisão de QA?

Protocolo pré-V27 de 25/12/2026. Referência do motor na revisão
`7a557dff98a4910fb48b9b76166045ce6e66aaaf`. Plano externo congelado
`b730e1145fd6a39892b764797b991233a02518f715ea610b457a1b20e2d14148`.
Este registro consolida o protocolo e os critérios definidos antes da
correção. Ver [medição](../../docs/engenharia/medicao-conhecimento.md) e
[relatório](../results/2026-12-25-paridade-conhecimento.md).

## Pergunta primária

Na mesma missão, com entrega automática e novas consultas permitidas,
quantas decisões comprovadas o Core acrescenta à busca por palavras?
Comparar D com B por família. Separar acerto do veredito, recuperação de
evidência e resultado com prova. As demais comparações são exploratórias.

## Sequência

1. Espelhar 12 situações abertas. Medir rota, estado, consulta, ordem e
   retorno completo. Tratar ausência de entrega separadamente. Verificar
   recusas, controle limpo, contaminação proposital e revogação.
2. Criar três acervos sintéticos antes de escolher as missões. Congelar
   fontes autorizadas, contexto, relógio e instância. Separar produto,
   perguntas, chave e revisão de pistas. Não usar a reserva anterior.
3. Pilotar 30 famílias, seis grupos, modelo Sonnet 5.6 medium. A e C usam
   pesquisa sob demanda por palavras e Core, respectivamente. B e D
   acrescentam a consulta inicial. E e F oferecem a orientação opcional
   a C e D. Alternar a ordem e restaurar a aplicação por sessão.
4. Em 12 famílias comparar também guia fornecido de início e ausência de
   acervo. Em outras execuções alterar uma regra aplicável, mantendo
   pedido e comportamento, em 12 pares B e D. São controles dependentes
   das famílias originais. Não somar ao tamanho da amostra.
5. Fechar todas as entregas antes da correção. Sem feedback ao operador.
   Exigir ação e efeito observável, veredito, referências recebidas que
   cubram uma alternativa suficiente e vínculo semântico correto. Aceitar
   critério local quando já explícito. Explicar insuficiência ou conflito.
   Manter falhas do operador no denominador. Separar rotas de prova novas,
   arbitragem e pendências. Não creditar pendências.
6. Rever perdas, contaminação, custo, dimensionamento e possibilidade de
   transferência antes de congelar uma confirmação. Exigir separação do
   cofre inclusive da autoridade do controlador. Ausência de comprovação
   de isolamento invalida o uso confirmatório. Não reaproveitar o piloto.

## Análise e limites

Contar ganhos, perdas e empates, com reamostragem de 10.000 conjuntos
de famílias dentro de cada classe. Usar percentis de 2,5% e 97,5%, com
semente derivada de `pilot-grade/D-B/v1`. Informar sensibilidade por
produto. Com poucos pares discordantes, o intervalo pode ser estreito
demais. Um empate sem discordância não demonstra equivalência.

Para estimar a necessidade de famílias, usar a fração de discordâncias
e, por cautela, seu limite superior unilateral de Wilson a 95% (z de
1,645). Para cada fração p, arredondar para cima o resultado de
`(1,96 √p + 0,842 √max(0, p − 0,01))² / 0,01`. Aproximação para detectar
dez pontos contra zero, poder de 80%. Se a estimativa conservadora
ultrapassar 240, não abrir a reserva.

Se todas as condições forem atendidas, usar dois ou mais produtos novos,
240 famílias inéditas em B e D e repetição pré-sorteada de 12 nos dois
grupos. Exigir ganho de cinco pontos, limite inferior positivo, custo por
prova até 10% maior, sem perda crítica, citação inventada decisiva ou
acesso indevido. Exigir 90% de tratamento de lacunas e no máximo 5% de
recusas indevidas ou falsos alarmes nos respectivos grupos. Investigar
perdas por classe acima de cinco pontos e concentração dos ganhos.
Medir 90% de recuperação inicial e final separadamente em 180 famílias
documentais e em 80 de múltiplas fontes. Não extrapolar sem precisão.

Teto de 72 horas, 252 sessões de desenvolvimento, 504 de confirmação,
37 reposições técnicas. Por operador, até 12 minutos, 40 mil tokens e
US$ 1. Para preparo e correção mensuráveis, quatro milhões de tokens
e US$ 100. Separar custos não medidos. Manter casos, chaves, prompts,
respostas e protótipos fora do repositório.
