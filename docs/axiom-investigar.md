# Investigar

O botão **Investigar** recebe um chamado, uma busca ou uma pergunta e devolve um parecer com provas. A IA lê o código e o Git, a AXIOM sobe o sistema, e os testes rodam de verdade. O que ele precisa entregar, e como saber se está bom, está nos [objetivos](axiom-investigar-objetivos.md). O motivo do desenho está em duas decisões: [usar código e o sistema rodando](arquitetura/decisoes/2027-01-01-investigar-com-codigo.md) e [deixar a IA investigar livre](arquitetura/decisoes/2027-01-01-investigacao-livre.md).

## Pedir

- **Chamado da fila:** abra o chamado no Painel e clique em **Investigar**. O texto completo vai junto. As imagens vão junto se você já as abriu no Painel. A AXIOM não entra no Zoho para buscá-las, e o pedido diz quais ficaram de fora.
- **Texto livre:** em **Investigações**, escreva o pedido. Exemplos: "procure bugs na tela de pedidos", "revisamos o perfil, dá para liberar?", "está certo que quem só lê consiga comentar?".

Não há mais nenhum passo até o parecer. O painel roda uma investigação por vez, e as outras esperam na fila. Não há limite de tempo, custo ou ações. **Cancelar** encerra na hora o sistema que subiu e apaga as cópias.

## O que acontece

| Passo              | O que acontece                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entender           | A IA lê o pedido, as imagens, o código, o Acervo e os chamados antigos e acha a entrega no Git                                                                                                                                                                                                                                                                                  |
| Subir as versões   | A AXIOM sobe a entregue e a anterior em cópias descartáveis, com os mesmos dados, enquanto a IA lê                                                                                                                                                                                                                                                                              |
| Investigar         | A IA testa o que quiser, do jeito que quiser, e anota todo problema que achar, novo ou antigo. Cada teste roda nas duas versões, do estado inicial, e a AXIOM mostra tudo o que mudou                                                                                                                                                                                           |
| Ver o que faltou   | Só depois do primeiro parecer, a AXIOM roda sozinha os testes guardados de outras investigações e mostra o que deu diferente, falhou ou não rodou, e as regras que a IA não citou. Avisa também quando nenhuma verificação respondeu diferente nas duas versões, porque o efeito da mudança ainda não apareceu. Sem novidade, não mostra nada. A IA testa mais se fizer sentido |
| Conferir as provas | A AXIOM recusa o que os testes não sustentam e pede explicação do que sumiu de uma versão para a outra                                                                                                                                                                                                                                                                          |

Há quatro tipos de pedido. A IA reconhece o tipo pelo texto:

| Pedido       | O parecer responde     |
| ------------ | ---------------------- |
| Chamado      | Atendeu? Quebrou algo? |
| Liberação    | Dá para liberar?       |
| Tela ou área | O que está quebrado?   |
| Pergunta     | É regra ou defeito?    |

O código original só é lido. O teste não sai deste computador, e o sistema sob teste recebe uma rede que recusa a internet.

## Ler o parecer

| Resultado                                                     | Quando                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aprovado                                                      | O pedido foi provado e nada novo quebrou                                                                                                                                                                                                                   |
| Aprovado com ressalva                                         | Há uma perda que a documentação, o Acervo aprovado ou um texto do próprio produto já avisava antes da entrega, algo que já estava errado antes passou a falhar de outro jeito ou um teste que passava antes foi descartado. Uma pessoa decide              |
| Aprovado sem comparar com a versão anterior                   | O pedido foi provado, mas só a versão entregue rodou. Uma regressão pode ter passado                                                                                                                                                                       |
| Reprovado                                                     | O pedido não foi atendido, ou a entrega criou um defeito. Em "dá para liberar?", reprova só o defeito novo ou o que a entrega promete e não faz, e o que já existia aparece à parte. Um defeito antigo que passou a acontecer onde antes funcionava é novo |
| Inconclusivo                                                  | Faltou prova. O parecer diz qual                                                                                                                                                                                                                           |
| Defeitos encontrados, Nenhum defeito encontrado ou Respondido | Busca e pergunta, que não têm entrega para aprovar                                                                                                                                                                                                         |

Cada defeito traz os passos, o esperado, o obtido e o valor na versão anterior. Defeito de tela traz também o print com o lugar circulado e o vídeo. O parecer separa quatro coisas: o defeito novo, o que já existia, a suspeita que nenhum teste provou e o que ficou sem testar. Ele também lista os testes descartados, com o motivo, e diz quais vieram de outras investigações.

"Nenhum defeito encontrado" quer dizer que os testes daquela investigação não acharam nada. Não prova que a tela não tem defeito.

## Ensinar a AXIOM a subir um produto

A receita é feita uma vez por produto, e a IA pode escrevê-la: numa sessão do Claude Code ou do Codex, peça "crie a receita do produto X seguindo `docs/axiom-investigar.md` e prove com `npm run axiom:receita`". Sem ela, o botão explica o que falta e não roda. Ela fica em `receitas/PRODUTO`, na pasta local da AXIOM (`AXIOM_HOME`, ou a pasta `axiom` dentro da pasta de dados), fora do produto e do Git.

`receita.json` diz como compilar e subir:

```json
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
  "privado": "/api/meus-pedidos",
  "guardar": [],
  "repor": [],
  "juntos": 2,
  "configuracoes": {
    "estoque": { "descricao": "controle de estoque ligado", "ambiente": { "ESTOQUE": "1" } }
  },
  "desligado": ["envio de e-mail"]
}
```

- `{copia}` é a pasta com o código daquela versão, `{dados}` é a pasta de dados, `{porta}` é uma porta livre, `{receita}` é a pasta da receita, `{versao}` é `anterior` ou `entregue`, e `{url:api}` é o endereço de outro serviço.
- `repositorio` é o nome cadastrado em **Repositórios**.
- `pronto` é um endereço que responde quando o serviço terminou de subir.
- `privado` é um endereço que só responde a quem entrou. Com ele, a prova da receita mostra que o login funciona.
- `guardar` e `repor` só são precisos quando os dados não ficam em arquivos de `{dados}`, como num banco externo. `guardar` roda uma vez, depois que os dados iniciais foram criados, e copia o banco para `{dados}`. `repor` roda antes de cada partida e devolve o banco ao que está em `{dados}`. Na primeira partida a pasta está vazia, então ele só limpa o banco. Use `{versao}` no nome do banco, porque as duas versões rodam ao mesmo tempo. Um precisa do outro, e a AXIOM recusa uma receita que só tenha `guardar`.
- `juntos` é quantos testes rodam ao mesmo tempo. O padrão é 1. Cada teste sobe as duas versões só para ele, e mais um par já fica pronto para o seguinte, então um número maior é mais rápido e gasta mais memória. Com `repor`, só pode ser 1, porque os dados são um só. Deixe 1 também se o produto grava arquivos na pasta `{copia}`, porque os testes da mesma versão a dividem.
- `configuracoes` lista outros jeitos de rodar o mesmo produto, como outro banco ou uma função que nasce desligada. É opcional. As variáveis de `ambiente` se somam às de cada serviço, sem compilar de novo. A IA escolhe uma por teste quando o pedido depende dela, e o parecer mostra qual foi usada. Não funciona junto com `repor`.
- `preparar` não pode deixar um programa aberto depois que termina, porque ele seguraria a pasta da cópia. A AXIOM já desliga os do Gradle, do .NET e do Nx.
- `desligado` lista o que a receita desligou. O parecer avisa.

`apoio.mjs` cria os dados iniciais e diz como cada pessoa entra:

```js
export async function semear({ pedir }) {
  await pedir('POST /cadastro', { corpo: { usuario: 'ana', senha: 'senha-de-teste' } })
}
export async function entrar({ pedir }, pessoa) {
  const { corpo } = await pedir('POST /entrar', {
    corpo: { usuario: pessoa, senha: 'senha-de-teste' },
  })
  return { Authorization: `Bearer ${corpo.token}` }
}
```

Se o produto tem telas, acrescente `entrarNaTela({ pagina, pedir, url }, pessoa)`, que preenche a tela de entrada com o [Playwright](https://playwright.dev/docs/locators). Nos cabeçalhos da resposta, `set-cookie` traz um cookie por linha.

Prove a receita antes de usar. O comando sobe as duas versões, confere que `privado` recusa quem não entrou, entra com cada pessoa repete tudo a partir do estado inicial e passa uma vez por cada configuração:

```bash
npm run axiom:receita -- PRODUTO
```

Use apenas contas e dados sintéticos. Um serviço que envia mensagens ou cobra precisa ser desligado na receita. A compilação roda com a rede do computador, porque pode instalar dependências.

## O que fica guardado

Cada investigação fica em `investigacoes/PRODUTO`, com o pedido, a conversa, os testes, os prints, os vídeos e o parecer. Só existe neste computador.

Cada teste de um parecer aceito também fica em `testes-guardados/PRODUTO`, só com os passos e o que observar. Quando outra investigação passa pelo mesmo código ou pelas mesmas ações, a AXIOM o roda de novo nas duas versões, depois que a IA já investigou por conta própria. Um teste guardado só acrescenta: ele não diz que algo está certo nem dispensa outro teste.

## Limites

- O terminal da IA é limitado por regras de comando do Claude Code e não substitui uma máquina isolada. O Git passa pela AXIOM, que só deixa ler.
- Um defeito que só aparece ao migrar dados antigos fica de fora, porque os dados nascem em cada versão.
- Sem a versão anterior, o parecer não diz se o defeito é novo.
- É preciso ter o Claude Code instalado e abrir o painel com `AXIOM_AGENTS=1`.
