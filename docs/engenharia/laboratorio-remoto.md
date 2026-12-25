# Laboratório em outra máquina

Subir sistemas, bancos e navegadores no computador de quem desenvolve já esgotou a memória e reiniciou a máquina. Quando o operador tem um servidor próprio para isso, o laboratório roda lá. No computador ficam o código, os agentes e o comando dos testes.

O endereço, o usuário e os serviços do servidor são dados do operador. Ficam na configuração SSH e na memória local dele, nunca neste repositório. Se a conexão falhar, avise. Não troque chaves nem configuração de rede.

Uma sessão de IA pede a vaga pela [fila do laboratório](fila-laboratorio.md), com `npm run lab`. É a fila que decide entre o servidor e o computador: com o servidor lotado ou fora do ar, ela usa o computador local só se sobrar memória e para os contêineres no fim. Não suba nada no computador por fora dela.

## Antes de subir

1. Peça a vaga. `npm run lab -- estado` mostra a memória livre e o que está ligado. Não toque no que não é deste laboratório.
2. Diga ao operador, em poucas linhas, o que vai subir e a soma dos limites de memória. Se passar do teto combinado, pare e avise.
3. Envie só o necessário, sem `node_modules`, `.git` ou builds, para uma pasta própria do projeto.

## Como montar

| Ponto | Regra |
| --- | --- |
| Imagem | Fonte oficial, leve, com versão ou digest fixo. Nada de `latest` |
| Memória | `mem_limit` em todo contêiner. A soma respeita o teto do operador |
| Porta | Publicada só em `127.0.0.1` do servidor e aberta no computador por túnel SSH |
| Reinício | `restart: "no"`. Nada liga sozinho |
| Quantidade | O que a vaga da fila permitir, com testes em paralelo conforme os núcleos |
| Fim | Devolver a vaga, que para os contêineres, fechar o túnel e conferir que parou. `pause` continua ocupando memória |

Apagar volume, limpar o Docker, reiniciar o servidor ou mudar rede exige autorização específica.

## Navegadores do Playwright

O navegador costuma pesar mais que o sistema testado. Ele também pode ficar no servidor, com a mesma versão do Playwright da suíte:

```sh
playwright run-server --host 0.0.0.0 --port 3000
```

No computador, depois do túnel, duas variáveis bastam e a suíte não muda:

| Variável | Valor |
| --- | --- |
| `PW_TEST_CONNECT_WS_ENDPOINT` | `ws://127.0.0.1:PORTA/` |
| `PW_TEST_CONNECT_EXPOSE_NETWORK` | `<loopback>` |

A segunda faz o navegador remoto enxergar o sistema pelo `localhost` do computador. Scripts que abrem o navegador por conta própria, fora do executor de testes, continuam locais.

## O que foi medido

Uma suíte de 20 testes, com a mesma versão do sistema e uma rodada de cada:

| Navegador | Em paralelo | Resultado | Duração |
| --- | --- | --- | --- |
| No computador | 2 | 20 passaram | 17,2 s |
| No servidor | 2 | os mesmos 20 | 20,9 s |
| No servidor | 3 | os mesmos 20 | 18,3 s |

Sistema e navegador somaram perto de 0,8 GB no servidor, um notebook antigo de dois núcleos. Tempos medidos em máquinas diferentes não se comparam: em análise de performance, fique em uma máquina só do começo ao fim.
