# Prova pela tela

`qa performance tela` abre a tela em um Chrome ou Edge já instalado, com perfil vazio, e guarda em `.qa/performance/<produto>/telas/<id>/` a tela, a aba Network (F12) e os tempos de cada visita.

## Na missão

Campo `telas`:

```json
{
  "telas": {
    "local": { "endereco": "http://127.0.0.1:5173", "permitir": ["POST /api/auth/login"] },
    "RLS": {
      "endereco": "https://rls.exemplo.com",
      "autorizado_por": "Quem autorizou",
      "permitir": ["POST /api/auth/login"]
    }
  }
}
```

- `permitir` lista só as escritas necessárias para abrir a tela, em geral o login. `POST /caminho` vale para a origem da tela e, no ambiente local, também para a da `api`. Se o login ficar em outro endereço, escreva-o inteiro: `POST https://login.exemplo.com/caminho`. Isso vale para chamadas feitas pela própria tela. Um login que leva o navegador para outro site não é aceito. As demais escritas são bloqueadas e aparecem na saída do comando.
- Endereço que não é local exige `autorizado_por`, `https` e autorização vigente. Nomes que indicam produção são recusados.

## Roteiro

```json
{
  "nome": "Pedidos > Lista",
  "api": "GET /api/v1/orders",
  "caminho": "/pedidos",
  "visitas": 5,
  "entrar": [
    { "abrir": "/login" },
    { "preencher": "#usuario", "valor": "consulta.teste" },
    { "preencher": "#senha", "valor": "${SENHA_API}" },
    { "clicar": "button[type=submit]" },
    { "esperar": "table" }
  ],
  "pronto": "table tbody tr",
  "esconder": [".email"]
}
```

- `api` é o mesmo texto usado em `comparar` e no achado, só para leitura (`GET`). Mantenha `{id}` no lugar do valor; o valor real vai em `caminho`.
- `pronto` só pode aparecer quando os dados chegam. Um seletor que já existe com a tela vazia mede errado.
- `esconder` cobre dados pessoais. Se um seletor não for encontrado, o comando recusa o print.
- `${NOME}` vem do ambiente do processo e não é gravado.

## Comandos

```text
qa performance tela --missao missao.json --roteiro tela.json --ambiente local --versao original --id pedidos-antes
qa performance tela --missao missao.json --roteiro tela.json --ambiente local --versao lote --id pedidos-depois
qa performance tela --missao missao.json --roteiro tela.json --ambiente RLS --id pedidos-rls
```

No ambiente local, deixe o frontend no ar, apontando para `api.endereco`. A CLI restaura a massa, sobe e encerra a versão da API. Nunca rode durante uma comparação. No compartilhado não use `--versao`: ela vale o que estiver publicado lá.

## A chamada no print

A lista da aba Network só desenha as linhas à vista. A captura rola a lista até a linha da chamada medida, achada pelo identificador que o navegador dá a ela, e só grava o print se o tempo dela estiver na imagem. Foi testado com 5, 9, 12 e 30 chamadas da mesma API, e com a medida no meio da lista. Acima disso não há teste. Se a chamada não aparecer, o comando falha, diz o motivo e não grava nada. As imagens são as da visita `visita_da_imagem` de `tela.json`, que começa em 0; a saída do comando conta a partir de 1.

## Círculo no tempo

A captura grava em `tela.json` onde o tempo da chamada medida aparece no print (`marca`). A marca falta em registros feitos antes dela, que aparecem sem círculo. O relatório desenha o círculo e o tempo dessa visita numa cópia do print, usada no painel e no chamado; o original fica ao lado, como `...-original.png`. "N ms a menos", em verde, só aparece num achado `comprovado`, no depois, comparado ao antes do mesmo lugar e chamada; nos demais fica "Depois: N ms", em âmbar. O círculo indica onde olhar e não muda o veredito. Se o desenho falhar, o relatório usa o original e avisa na saída.

## Limites

- Login em outro domínio (SSO) e tela que recebe os dados por WebSocket não funcionam. Registre a tela como não verificada.
- Um frontend que guarda o login só na memória volta para a entrada a cada visita.
- Se a tela chamar a API mais de uma vez, vale a primeira chamada que terminar.
- Poucas visitas oscilam. Use a tela como prova do que o usuário vê, não para decidir se houve ganho.
- `api` aceita somente leitura (`GET`, `HEAD`, `OPTIONS`) e casa com o caminho inteiro, com ou sem o prefixo de `api.endereco`. Um prefixo diferente precisa vir escrito em `api`.
- Um caminho em `permitir` vale na origem da tela e, no ambiente local, na de `api.endereco`. Outro host exige o endereço completo, como `POST https://login.exemplo.com/token`. Uma escrita que redirecione com o corpo (307 ou 308) ou para outra origem é recusada.
- Antes e depois precisam chamar o mesmo caminho com os mesmos valores. Só datas podem mudar, quando acompanham o dia da captura (como "últimos sete dias").
- No ambiente compartilhado, uma chamada da tela para um endereço com cara de produção (`prod`, `live`), mesmo de terceiro, invalida o print.
- Para barrar escritas enviadas na saída da página e por processos em segundo plano, `sendBeacon` e `fetch` com `keepalive` que escrevem são anulados dentro da página, e SharedWorker fica desligado. Um código que contorne essas funções de propósito não é contido.
- Um `GET` que altera dados no sistema passa como leitura. Confira no código as chamadas da tela antes de abri-la.
- Durante a captura, o navegador abre uma porta de depuração em `127.0.0.1`. Outro programa desta máquina poderia se conectar a ela enquanto ela existe.
- A conferência de que nada responde em `api.endereco` acontece antes de ligar a versão. Uma medição que esteja no intervalo entre duas rodadas não é percebida: não capture a tela durante uma comparação.
- Com a versão encerrada, a chamada que passou pelo frontend precisa falhar. Um frontend que responda sozinho (cache ou erro 4xx próprio) é recusado como se estivesse ligado a outro backend.
- A escrita permitida é enviada fora do navegador para não seguir redirecionamentos. Atrás de um proxy corporativo, o login do ambiente compartilhado pode falhar.
- O navegador responde sozinho a verificação de CORS durante a interceptação, então um erro de CORS do sistema pode não aparecer.
