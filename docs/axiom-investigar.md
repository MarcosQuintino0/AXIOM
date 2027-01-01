# Investigar

O botão **Investigar** recebe um chamado, uma busca ou uma pergunta e devolve um parecer com provas. A IA lê o código e o Git, a AXIOM sobe o sistema, e os testes rodam de verdade. O motivo do desenho está na [decisão](arquitetura/decisoes/2027-01-01-investigar-com-codigo.md).

## Pedir

- **Chamado da fila:** abra o chamado no Painel e clique em **Investigar**. O texto completo vai junto.
- **Texto livre:** em **Investigações**, escreva o pedido. Exemplos: "procure bugs na tela de pedidos", "está certo que quem só lê consiga comentar?".

Não há mais nenhum passo até o parecer. Uma investigação roda por vez neste computador, e as outras esperam na fila. Não há limite de tempo, custo ou ações. **Cancelar** encerra o sistema que subiu e apaga as cópias.

## O que acontece

| Passo | O que a AXIOM faz |
| --- | --- |
| Entender | A IA acha a entrega no Git e lê o código, o Acervo e os chamados antigos |
| Ambiente | Sobe a versão entregue e a anterior, com os mesmos dados, em cópias descartáveis |
| Plano | Lista o que o pedido exige e o que a mudança pode quebrar. Depois dele, a AXIOM acrescenta regras ligadas ao código e testes guardados |
| Testes | Roda cada teste nas duas versões, sempre do estado inicial, e compara tudo o que o sistema respondeu |
| Conferência | Recusa o parecer que os testes não sustentam e diz à IA o que falta |

O código original só é lido. O teste não sai deste computador, e o sistema sob teste recebe uma rede que recusa a internet.

## Ler o parecer

| Resultado | Quando |
| --- | --- |
| Aprovado | O pedido foi provado e nada novo quebrou |
| Aprovado com ressalva | Há uma perda que uma regra anterior à entrega já avisava. Uma pessoa decide |
| Reprovado | O pedido não foi atendido, ou a entrega criou um defeito |
| Inconclusivo | Faltou prova. O parecer diz qual |
| Defeitos encontrados, Nenhum defeito encontrado ou Respondido | Busca e pergunta, que não têm entrega para aprovar |

Cada defeito traz os passos, o esperado, o obtido e o valor na versão anterior. Defeito de tela traz também o print com o lugar circulado e o vídeo. O parecer separa o defeito novo do que já existia e lista os testes descartados, o motivo e o que ficou sem testar.

"Nenhum defeito encontrado" quer dizer que os testes daquela investigação não acharam nada. Não prova que a tela não tem defeito.

## Ensinar a AXIOM a subir um produto

A receita é feita uma vez por produto, e a IA pode escrevê-la: numa sessão do Claude Code ou do Codex, peça "crie a receita do produto X seguindo `docs/axiom-investigar.md` e prove com `npm run axiom:receita`". Sem ela, o botão explica o que falta e não roda. Ela fica em `receitas/PRODUTO`, na pasta local da AXIOM (`AXIOM_HOME`, ou a pasta `axiom` dentro da pasta de dados), fora do produto e do Git.

`receita.json` diz como compilar e subir:

~~~json
{
  "descricao": "O que a IA precisa saber para usar o sistema: rotas, pessoas, dados que já existem.",
  "servicos": [
    {
      "nome": "api",
      "repositorio": "dono/nome",
      "preparar": [{ "comando": ["npm.cmd", "ci"], "ambiente": {} }],
      "subir": ["node", "{copia}/src/server.js"],
      "pronto": "/",
      "ambiente": { "PORTA": "{porta}", "BANCO": "{dados}/loja.db" }
    }
  ],
  "pessoas": { "ana": "solicitante", "bruno": "gestor" },
  "repor": [],
  "desligado": ["envio de e-mail"]
}
~~~

- `{copia}` é a pasta com o código daquela versão, `{dados}` é a pasta de dados, `{porta}` é uma porta livre, `{receita}` é a pasta da receita, `{versao}` é `anterior` ou `entregue`, e `{url:api}` é o endereço de outro serviço.
- `repositorio` é o nome cadastrado em **Repositórios**.
- `pronto` é um endereço que responde quando o serviço terminou de subir.
- `repor` só é preciso quando os dados não ficam em arquivos de `{dados}`. São comandos que devolvem o banco ao estado inicial. Use `{versao}` no nome do banco, porque as duas versões rodam ao mesmo tempo.
- `desligado` lista o que a receita desligou. O parecer avisa.

`apoio.mjs` cria os dados iniciais e diz como cada pessoa entra:

~~~js
export async function semear({ pedir }) {
  await pedir('POST /cadastro', { corpo: { usuario: 'ana', senha: 'senha-de-teste' } })
}
export async function entrar({ pedir }, pessoa) {
  const { corpo } = await pedir('POST /entrar', { corpo: { usuario: pessoa, senha: 'senha-de-teste' } })
  return { Authorization: `Bearer ${corpo.token}` }
}
~~~

Se o produto tem telas, acrescente `entrarNaTela({ pagina, pedir, url }, pessoa)`, que preenche a tela de entrada com o [Playwright](https://playwright.dev/docs/locators).

Prove a receita antes de usar. O comando sobe as duas versões, entra com cada pessoa e repete tudo a partir do estado inicial:

~~~bash
npm run axiom:receita -- PRODUTO
~~~

Use apenas contas e dados sintéticos. Um serviço que envia mensagens ou cobra precisa ser desligado na receita. A compilação roda com a rede do computador, porque pode instalar dependências.

## O que fica guardado

Cada investigação fica em `investigacoes/PRODUTO`, com o pedido, a conversa, os testes, os prints, os vídeos e o parecer. Só existe neste computador.

Um teste que provou algo também fica em `testes-guardados/PRODUTO`, sem o resultado. Numa entrega que mexe no mesmo código, a AXIOM o acrescenta ao plano para ser rodado de novo. Um teste guardado nunca dispensa outro.

## Limites

- O terminal da IA é limitado por regras de comando do Claude Code e não substitui uma máquina isolada.
- Um defeito que só aparece ao migrar dados antigos fica de fora, porque os dados nascem em cada versão.
- Sem a versão anterior, o parecer não diz se o defeito é novo.
- É preciso ter o Claude Code instalado e abrir o painel com `AXIOM_AGENTS=1`.
