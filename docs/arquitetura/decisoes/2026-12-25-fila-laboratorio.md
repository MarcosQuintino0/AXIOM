# 2026-12-25-fila-laboratorio · Fila do laboratório e prefixo reservado

Estado · Aceita · 2026-12-25

## Contexto

Várias sessões dividem um servidor pequeno e o computador de quem desenvolve. A fila precisa parar contêineres de quem travou sem atingir o trabalho de outra pessoa. Na primeira versão, a vaga levava o nome de projeto Compose escolhido no pedido, e qualquer contêiner que aparecesse depois com esse nome passava a ser tratado como da vaga.

## Decisão

O projeto Compose de toda vaga é `fila-<projeto>`. O prefixo é reservado e a fila só executa `stop`, só em projetos com ele. Um projeto `fila-` ligado sem vaga ativa é sobra da fila e pode ser parado.

A fila do servidor vive no próprio servidor, sob `flock`, e a do computador local, sob uma trava do sistema. O endereço do servidor fica em configuração local, fora do repositório. O uso está em [fila do laboratório](../../engenharia/fila-laboratorio.md).

## Consequências

Um contêiner iniciado por fora, mesmo com o nome informado no pedido, não é parado. Volumes continuam reaproveitáveis, porque o nome efetivo não muda. Quem sobe contêiner sem usar `LAB_PROJETO` fica fora da limpeza. Ninguém pode usar o prefixo `fila-` fora da fila, e cada máquina tem uma única fila.
