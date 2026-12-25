# Fila do laboratório

Várias sessões de IA dividem o mesmo servidor caseiro. Esta fila organiza a vez de cada uma, usa o computador local quando o servidor lota e para os contêineres no final.

## Como usar

O jeito normal é `usar`. Ele pede a vaga, roda o comando e devolve a vaga, mesmo se o comando falhar ou você apertar Ctrl+C.

```sh
npm run lab -- usar --projeto loja-teste --memoria 1024 --tipo navegador -- node meu-laboratorio.js
```

| Comando | Para quê |
| --- | --- |
| `usar ... -- comando` | Pede, roda e devolve |
| `pedir ...` | Pede e fica com a vaga até `devolver` ou até o prazo |
| `devolver ID` | Para os contêineres da vaga, confere e mostra a memória livre |
| `estado` | Mostra quem usa, quem espera e o que está ligado por fora |

| Opção | Sentido | Padrão |
| --- | --- | --- |
| `--projeto` | Nome do projeto Compose do laboratório (obrigatório) | |
| `--memoria` | Soma dos limites de memória, em MB (obrigatório) | |
| `--tipo` | `leve`, `navegador` ou `medicao` | `leve` |
| `--cpus` | Soma dos limites de processador | 1, 2 ou 4, conforme o tipo |
| `--prazo` | Minutos até a vaga vencer | 30 |
| `--esperar` | Minutos que aceita ficar na fila | 60 |

No Windows, comandos como `npm` precisam de `cmd /c npm ...` depois do `--`.

## O que o seu comando recebe

O comando roda no seu computador e descobre onde o laboratório deve subir pelas variáveis:

| Variável | No servidor | No computador |
| --- | --- | --- |
| `LAB_ONDE` | `servidor` | `pc` |
| `LAB_SSH` | destino SSH | vazio |
| `LAB_DOCKER` | comando do Docker lá | `docker` |
| `LAB_PROJETO` e `COMPOSE_PROJECT_NAME` | projeto | projeto |
| `LAB_MEMORIA`, `LAB_CPUS` | limites pedidos | limites pedidos |

No servidor, envie os arquivos e rode por SSH, por exemplo `ssh "$LAB_SSH" "$LAB_DOCKER compose -p $LAB_PROJETO up -d"`.

Todo contêiner precisa do rótulo do projeto (o Compose já coloca) e de limite de memória e de processador. No `usar`, a fila confere isso enquanto o comando roda. Contêiner sem limite, ou soma acima do pedido, para o comando e devolve a vaga.

## Regras

- O servidor tem 3 vagas: `leve` ocupa 1, `navegador` ocupa 2 e `medicao` ocupa as 3. A soma de memória vai até 4 GB.
- A fila do servidor é por ordem de chegada. Ninguém passa na frente, então uma medição não espera para sempre.
- Laboratório ligado por fora da fila também ocupa vaga. Os serviços da casa, listados na configuração, são ignorados.
- Com o servidor lotado ou fora do ar, a fila usa o computador local: um laboratório por vez, até 3 GB, e só se sobrarem 2,5 GB livres. Se não couber, o pedido espera.
- `medicao` nunca muda de máquina.
- `usar` renova um sinal de vida. Sem sinal por 90 segundos, ou passado o prazo, um vigia para os contêineres daquele projeto e libera a vaga. No `pedir`, vale só o prazo.
- A fila só executa `stop`, e só no projeto da vaga. Não apaga contêiner, volume ou dado.
- Se a própria fila abriu o Docker Desktop, ela o fecha quando nada mais está ligado. Se ele já estava aberto, continua aberto.
- Um projeto que já está ligado por fora da fila não recebe vaga, para a fila nunca parar o trabalho de outra sessão.

A fila organiza quem combina de usá-la. Ela não impede que alguém ligue contêineres direto.

## Configuração

O endereço do servidor é um dado privado. Ele fica em `~/.qa-intelligence/laboratorio.json`, fora do repositório. Exemplo com dados fictícios:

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

No servidor, a fila precisa de Linux com `flock` e Docker. O próprio comando envia o script para `~/laboratorio/fila`.

## Se algo der errado

| Situação | O que fazer |
| --- | --- |
| "Não consegui devolver" | Espere o vigia ou rode `devolver ID` quando a conexão voltar |
| Vaga presa no `pedir` | `estado` mostra o ID; `devolver ID` libera |
| Pedido parado na fila | A mensagem diz o motivo; `estado` mostra quem está na frente |
