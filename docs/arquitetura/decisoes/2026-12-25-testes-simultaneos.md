# 2026-12-25-testes-simultaneos · Testes simultâneos por padrão

Estado · Aceita · 2026-12-25

Substitui a distribuição de processos do [ADR 0007](0007-paralelismo.md), inclusive o processo único no Windows. A campanha própria do Windows que ele pedia não foi feita. No lugar dela, a CI rodou duas vezes nos dois sistemas sem falha causada pela execução simultânea, uma delas em máquina sete vezes mais lenta.

## Contexto

As máquinas gratuitas têm quatro núcleos. A CI usava um ou dois, porque só os arquivos de uma lista revisada podiam rodar juntos. Todo teste novo entrava na fila de um por vez, então a espera crescia junto com a suíte. Dois terços do tempo no Linux estavam nessa fila.

## Decisão

Um arquivo de teste divide a máquina com os outros, a menos que esteja na [lista de exceções](../../../quality/serial-files.json), com o motivo. Ficam nela os que medem tempo de tela, a instalação real do pacote e a disputa entre processos. Os dois sistemas usam quatro processos.

O número de partes vai de 6 a 8 conforme os tempos versionados. O teto deixa máquinas para outro PR, porque o plano gratuito limita a 20 os trabalhos simultâneos.

As verificações estáticas que só leem os fontes rodam ao mesmo tempo na CI. No computador de quem desenvolve continuam em fila, para poupar memória.

## Consequências

O tempo ainda cresce com a suíte depois que o teto de 8 partes é atingido. Esta decisão ganha espaço, mas não resolve o crescimento.

Um teste que compartilha pasta, porta ou build pode falhar na CI, às vezes de forma intermitente. A correção é isolar o teste. Repetir até ficar verde continua proibido.

Os tempos versionados agora são medidos com quatro processos disputando a máquina e são maiores que os de um arquivo sozinho. Não os compare com os anteriores.
