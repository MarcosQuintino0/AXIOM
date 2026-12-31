# Fila do laboratório

Várias sessões de IA dividem um ou mais servidores caseiros. Esta fila organiza a vez de cada uma, escolhe a máquina e para os contêineres no final. Ela tenta os servidores na ordem da configuração e recorre ao computador local quando todos lotam.

## Como usar

O jeito normal é `usar`. Ele pede a vaga, roda o seu script e devolve a vaga, mesmo se o script falhar ou você apertar Ctrl+C.

Este exemplo completo sobe um contêiner pequeno. Salve como `meu-laboratorio.mjs`:

```js
import { execFileSync } from 'node:child_process'

const { LAB_SSH, LAB_DOCKER, LAB_PROJETO } = process.env
// `docker run` precisa do rótulo do projeto e dos dois limites. O Compose põe o rótulo sozinho.
const run =
  `run -d --rm --label com.docker.compose.project=${LAB_PROJETO} ` +
  '--memory 64m --cpus 0.5 alpine:3.22 sleep 600'

if (LAB_SSH) execFileSync('ssh', [LAB_SSH, `${LAB_DOCKER} ${run}`], { stdio: 'inherit' })
else execFileSync('docker', run.split(' '), { stdio: 'inherit' })
// Os seus testes vêm aqui. Quando o script termina, a fila para o contêiner.
```

```sh
npm run lab -- usar --projeto loja-teste --memoria 64 --cpus 0.5 -- node meu-laboratorio.mjs
```

| Comando               | Para quê                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `usar ... -- comando` | Pede, roda e devolve                                                                             |
| `pedir ...`           | Pede uma vaga no servidor, mostra as variáveis dela e fica com ela até `devolver` ou até o prazo |
| `devolver ID`         | Para os contêineres da vaga, confere e mostra a memória livre                                    |
| `estado`              | Mostra quem usa, quem espera e o que está ligado por fora, e para as sobras da fila              |

| Opção        | Sentido                                                                   | Padrão                     |
| ------------ | ------------------------------------------------------------------------- | -------------------------- |
| `--projeto`  | Nome do projeto Compose do laboratório (obrigatório)                      |                            |
| `--memoria`  | Soma dos limites de memória, em MB (obrigatório)                          |                            |
| `--tipo`     | `leve`, `navegador` ou `medicao`                                          | `leve`                     |
| `--cpus`     | Soma dos limites de processador                                           | 1, 2 ou 4, conforme o tipo |
| `--prazo`    | Minutos até a vaga vencer, no máximo 240                                  | 30                         |
| `--esperar`  | Minutos que aceita ficar na fila, no máximo 240                           | 60                         |
| `--servidor` | Aceita só o servidor com esse nome na configuração, sem trocar de máquina | qualquer um                |

No Windows, comandos como `npm` precisam de `cmd /c npm ...` depois do `--`.

Use em `devolver` somente o ID que a sua própria sessão recebeu. O `estado` mostra os IDs dos outros para consulta, não para devolver.

## Nome do projeto

A fila acrescenta `fila-` ao que você informa: `--projeto loja-teste` vira o projeto Compose `fila-loja-teste`. Esse prefixo é reservado. A fila só para projetos com ele, então um `loja-teste` ligado por outra pessoa nunca é tocado. O nome não muda de uma vez para outra, e os volumes continuam sendo reaproveitados.

Suba tudo com `LAB_PROJETO`. Um contêiner fora desse nome não é da vaga e ninguém o para por você.

## O que o seu comando recebe

O comando roda no seu computador e descobre onde o laboratório deve subir pelas variáveis. No `pedir`, elas são mostradas na tela.

| Variável                               | No servidor                      | No computador   |
| -------------------------------------- | -------------------------------- | --------------- |
| `LAB_ONDE`                             | `servidor`                       | `pc`            |
| `LAB_SERVIDOR`                         | nome do servidor na configuração | vazio           |
| `LAB_SSH`                              | destino SSH                      | vazio           |
| `LAB_DOCKER`                           | comando do Docker lá             | `docker`        |
| `LAB_PROJETO` e `COMPOSE_PROJECT_NAME` | `fila-` mais o projeto           | igual           |
| `LAB_MEMORIA`, `LAB_CPUS`              | limites pedidos                  | limites pedidos |

No servidor, envie os arquivos e rode por SSH, por exemplo `ssh "$LAB_SSH" "$LAB_DOCKER compose -p $LAB_PROJETO up -d"`.

Todo contêiner precisa do rótulo do projeto (o Compose já coloca; no `docker run`, use `--label com.docker.compose.project=$LAB_PROJETO`) e de limite de memória e de processador. No `usar`, a fila confere isso enquanto o comando roda. Contêiner sem limite, ou soma acima do pedido, para o comando e devolve a vaga.

Se todos os contêineres do projeto usam o mesmo `--cpuset-cpus`, vale o menor número entre a soma dos limites e a quantidade de núcleos do conjunto. Assim cada contêiner acelera enquanto os outros esperam, e o total continua dentro da vaga.

## Regras

- Cada servidor tem os próprios limites. O padrão é de 3 vagas e 4 GB na soma de memória, com 512 MB livres de folga. `leve` ocupa 1 vaga, `navegador` ocupa 2 e `medicao` ocupa o servidor inteiro.
- O pedido vai para o primeiro servidor da lista em que cabe. Sem lugar em nenhum, ele entra na fila de todos os que o comportariam e fica com o primeiro que abrir.
- A memória prometida a uma vaga fica reservada inteira, mesmo antes de os contêineres subirem.
- A fila do servidor é por ordem de chegada para vaga e memória, então uma medição não espera para sempre. Um pedido que só espera o próprio projeto ficar livre não segura os outros.
- Laboratório ligado por fora da fila também ocupa vaga e memória. O processador dele não entra na soma. Os serviços da casa, listados na configuração, são ignorados e não podem ser pedidos.
- Com os servidores lotados ou fora do ar, o `usar` recorre ao computador local: um laboratório por vez, até 3 GB, e só se sobrarem 2,5 GB livres. Se não couber, o pedido espera. O `pedir` fica só no servidor.
- `medicao` espera o servidor preferido e só passa para o próximo se a conexão com ele falhar antes de ele responder pela primeira vez. A troca aparece na mensagem. Nunca vai para o computador. Tempos de máquinas diferentes não se comparam: em uma série de medidas, fixe a máquina com `--servidor`.
- Um pedido que nunca caberá falha na hora, com o motivo.
- `usar` renova um sinal de vida. Sem sinal por 90 segundos, ou passado o prazo, um vigia para os contêineres daquele projeto e libera a vaga. No `pedir`, vale só o prazo.
- Contêiner de projeto `fila-` ligado sem vaga é sobra da própria fila. O próximo uso da fila (inclusive `estado`) o para.
- A fila só executa `stop`, e só em projetos `fila-`. Não apaga contêiner, volume ou dado.
- A fila só fecha o Docker Desktop se foi ela que abriu aquela mesma sessão dele e nada está ligado. Na dúvida, deixa aberto.
- Use uma única fila por máquina e não liste a mesma máquina duas vezes em `servidores`. Um `QA_LAB_HOME` diferente conta como outra fila, e duas filas no mesmo Docker tratariam os contêineres uma da outra como sobra.
- Não rode `npm run lab` no próprio servidor. A fila recusa quando encontra a trava do servidor em `~/laboratorio/fila`.
- Se o estado da fila for apagado à mão, ela avisa e deixa de parar sobras enquanto houver sinal de vida sem vaga.

A fila organiza quem combina de usá-la. Ela não impede que alguém ligue contêineres direto.

## Configuração

O endereço do servidor é um dado privado. Ele fica em `~/.axiom/laboratorio.json`, fora do repositório. Exemplo com dados fictícios:

```json
{
  "servidor": {
    "ssh": "meu-servidor",
    "docker": "sudo docker",
    "ignorar": ["monitoramento"]
  },
  "pc": { "ignorar": ["banco-pessoal*"] }
}
```

`ssh` é um nome já configurado no SSH, que entre sem pedir senha. `ignorar` aceita nomes de projeto Compose ou de contêiner, com `*` no final. Sem o arquivo, a fila usa somente o computador local.

Com mais de um servidor, use a lista `servidores`, do preferido para o último:

```json
{
  "servidores": [
    {
      "nome": "forte",
      "ssh": "servidor-forte",
      "vagas": 4,
      "memoria": 16384,
      "reserva": 6144,
      "processadores": 12
    },
    {
      "nome": "antigo",
      "ssh": "meu-servidor",
      "docker": "sudo docker",
      "ignorar": ["monitoramento"]
    }
  ],
  "pc": { "ignorar": ["banco-pessoal*"] }
}
```

| Campo           | Sentido                                                 | Padrão                                      |
| --------------- | ------------------------------------------------------- | ------------------------------------------- |
| `nome`          | Como o servidor aparece nas mensagens e em `--servidor` | `servidor`, `servidor-2` e assim por diante |
| `docker`        | Comando do Docker naquela máquina                       | `docker`                                    |
| `pasta`         | Pasta da fila no servidor                               | `laboratorio/fila`                          |
| `vagas`         | Quantidade de vagas                                     | 3                                           |
| `memoria`       | Soma máxima prometida às vagas, em MB                   | 4096                                        |
| `reserva`       | Memória que precisa sobrar livre, em MB                 | 512                                         |
| `processadores` | Soma máxima prometida às vagas                          | sem limite                                  |

Em um computador que também é usado por alguém, deixe `reserva` e `processadores` com folga para essa pessoa. A soma de `memoria` e `reserva` precisa caber na memória que costuma estar livre. Se não couber, um pedido grande segura a fila daquele servidor até desistir. Um campo desconhecido na lista é recusado.

O formato anterior, com um só `servidor`, continua valendo. Se os dois estiverem no arquivo, `servidores` prevalece, e uma cópia antiga da AXIOM continua lendo `servidor`.

No servidor, a fila precisa de Linux com `flock` e Docker. O próprio comando envia o script para `~/laboratorio/fila`.

## Se algo der errado

| Situação                        | O que fazer                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Não consegui devolver"         | Espere o vigia ou rode `devolver ID` quando a conexão voltar                                                                                                                                                                                                                                    |
| Vaga presa no `pedir`           | Rode `devolver` com o ID que a sua sessão recebeu. Vaga de outra sessão vence sozinha no prazo                                                                                                                                                                                                  |
| "Não confirmei a saída da fila" | Se você recebeu a vaga em outra máquina, siga o trabalho: a sobra vence em até 90 segundos no `usar`, e o `devolver` do final limpa todas as máquinas no `pedir`. Não rode `devolver` antes disso, porque o ID é o mesmo da vaga em uso. Se o `pedir` desistiu sem vaga, `devolver ID` é seguro |
| Pedido parado na fila           | A mensagem diz o motivo; `estado` mostra quem está na frente                                                                                                                                                                                                                                    |
