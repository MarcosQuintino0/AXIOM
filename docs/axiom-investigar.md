# Investigar

O botão **Investigar** recebe um chamado, uma procura ou uma pergunta e devolve um parecer com provas. A IA lê o código e o Git, a AXIOM sobe o sistema, e os testes rodam de verdade. O que ele precisa entregar, e como saber se está bom, está nos [objetivos](axiom-investigar-objetivos.md). O motivo do desenho está em duas decisões: [usar código e o sistema rodando](arquitetura/decisoes/2027-01-01-investigar-com-codigo.md) e [deixar a IA investigar livre](arquitetura/decisoes/2027-01-01-investigacao-livre.md).

## Pedir

- **Chamado da fila:** abra o chamado no Painel e clique em **Investigar**. O texto completo vai junto. As imagens vão junto se você já as abriu no Painel. A AXIOM não entra no Zoho para buscá-las, e o pedido diz quais ficaram de fora.
- **Texto livre:** em **Investigações**, escreva o pedido. Exemplos: "procure bugs na tela de pedidos", "revisamos o perfil, dá para liberar?", "está certo que quem só lê consiga comentar?".

Não há mais nenhum passo até o parecer. O painel roda uma investigação por vez, e as outras esperam na fila. Não há limite de tempo, custo ou ações. **Cancelar** encerra na hora o sistema que subiu e apaga as cópias.

## Três skills

Cada situação tem a sua skill, com a mesma base. O clique em um chamado usa sempre a primeira. Em texto livre, a IA lê o pedido e escolhe.

| Skill              | Responde               | Até onde vai                                                                                                                                                                                |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chamado ou entrega | Atendeu? Quebrou algo? | O pedido, o uso comum e os casos ruins dele, tudo o que depende do que mudou e as regressões. Um defeito antigo de outra tela fica de fora. Um do mesmo caminho entra à parte, sem reprovar |
| Procura de bugs    | O que está quebrado?   | A área pedida inteira, com defeitos novos e antigos                                                                                                                                         |
| Pergunta           | É regra ou defeito?    | O caso da pergunta e os vizinhos que mudariam a resposta                                                                                                                                    |

Os textos ficam em [`skills/`](../src/modules/axiom/investigate/skills/base.md).

## O que acontece

| Passo                    | O que acontece                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entender                 | A IA lê o pedido, as imagens e o código, e acha a entrega no Git. O Acervo e os chamados antigos ficam à mão, com um índice, para consultar quando precisar                                                                                                                                                                                                                                                    |
| Subir as versões         | A AXIOM sobe a entregue e a anterior em cópias descartáveis, com os mesmos dados, enquanto a IA lê. Ela também lista o que mudou e os arquivos que usam o que mudou, mesmo em outro repositório                                                                                                                                                                                                                |
| Escolher onde aprofundar | Em um chamado, a IA vê o que mudou e quem usa o que mudou, e decide, lugar por lugar, se basta testar o uso comum ou se precisa ir a fundo. Ela escreve o motivo, e ele aparece no parecer. A escolha pode aumentar no meio, quando uma resposta estranha                                                                                                                                                      |
| Investigar               | A IA testa o que quiser, do jeito que quiser, e anota todo problema que achar. Cada teste roda nas duas versões, do estado inicial, e a AXIOM mostra tudo o que mudou. Um teste também pode criar os dados na versão anterior e abri-los na entregue. Se a entregue nem abre com eles, isso já é um defeito com prova                                                                                          |
| Ver o que faltou         | Só depois do primeiro parecer, a AXIOM roda os testes guardados de outras investigações e mostra o que deu diferente, falhou ou não rodou, as regras que a IA não citou e as suspeitas que ficaram sem prova. Sem novidade, não mostra nada                                                                                                                                                                    |
| Conferir as provas       | A AXIOM recusa o que os testes não sustentam e pede explicação do que sumiu de uma versão para a outra. Também pede o motivo quando a IA tira do parecer algo que ela mesma tinha lido como pedido. Em um chamado, cada lugar que mudou ou que depende da mudança precisa de um teste ou de um motivo lido no código. Uma suspeita que dá para testar volta para a IA testar. Sem isso, o parecer não é aceito |

O código original só é lido. O teste não sai deste computador, e o sistema sob teste recebe uma rede que recusa a internet.

## Ler o parecer

| Resultado                                                     | Quando                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aprovado                                                      | O pedido foi provado e nada novo quebrou                                                                                                                                                                                                                                                                                                                  |
| Aprovado com ressalva                                         | O pedido funciona e há um defeito leve, novo ou em um canto do que foi pedido, há uma perda que a documentação, o Acervo aprovado ou um texto do próprio produto já avisava antes da entrega, algo que já estava errado antes passou a falhar de outro jeito ou um teste que passava antes foi descartado. Uma pessoa decide                              |
| Aprovado sem comparar com a versão anterior                   | O pedido foi provado, mas só a versão entregue rodou. Uma regressão pode ter passado                                                                                                                                                                                                                                                                      |
| Reprovado                                                     | O pedido não foi atendido, ou a entrega criou um defeito grave: no uso normal, a tarefa não termina, o sistema perde, altera, calcula ou mostra errado um dado, mesmo com tudo informado certo, ou alguém vê ou faz o que não pode. O que já existia aparece à parte e não reprova. Um defeito antigo que passou a acontecer onde antes funcionava é novo |
| Inconclusivo                                                  | Faltou prova. O parecer diz qual                                                                                                                                                                                                                                                                                                                          |
| Defeitos encontrados, Nenhum defeito encontrado ou Respondido | Procura e pergunta, que não têm entrega para aprovar                                                                                                                                                                                                                                                                                                      |

Cada defeito traz a gravidade, a regra que ele contraria ou "sem regra escrita", os passos, o esperado, o obtido e o valor na versão anterior. Defeito de tela traz também o print com o lugar circulado e o vídeo. O parecer separa quatro coisas: o defeito novo, o que já existia, a suspeita, com o motivo de ter ficado sem prova, e o que ficou sem testar. Em um chamado, "Onde a mudança chega" mostra cada lugar afetado, diz se ele foi testado a fundo, só no uso comum ou se só o código foi lido, e por quê. O parecer também lista os testes descartados, com o motivo, e diz quais vieram de outras investigações.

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

Cada teste de um parecer aceito também fica em `testes-guardados/PRODUTO`, só com os passos e o que observar. Quando outra investigação passa pelo mesmo código ou pelas mesmas ações, a AXIOM o roda de novo nas duas versões, depois que a IA já investigou por conta própria. Um teste guardado só acrescenta: ele não diz que algo está certo nem dispensa outro teste. Os defeitos provados em investigações anteriores do mesmo produto aparecem junto dos chamados antigos.

## O Acervo

O [Acervo](engenharia/acervo.md) ligado ao produto vai para a investigação separado por área, com um índice do que há em cada arquivo. A IA consulta quando precisa de uma regra. Uma regra vencida aparece marcada e não vale como resultado esperado. Um produto sem Acervo é investigado do mesmo jeito, e o parecer diz quais defeitos não têm regra escrita.

## Limites

- O terminal da IA é limitado por regras de comando do Claude Code e não substitui uma máquina isolada. O Git passa pela AXIOM, que só deixa ler.
- O teste com dados da versão anterior só funciona quando o produto guarda tudo em arquivos de `{dados}`, ou quando a receita tem `guardar` e `repor`. Com banco só em memória, ele avisa que não dá.
- A lista do que depende da mudança procura, em todos os repositórios, as funções e os nomes de dados das linhas alteradas. Ficam de fora os nomes de uma palavra só, como `total`, e os que aparecem em mais de um quinto dos arquivos. Uma ligação que não usa o nome, como um cálculo feito dentro do banco ou o caminho antigo de um arquivo que mudou de pasta, depende da leitura da IA.
- A lista mostra até 20 arquivos. Primeiro entram os que são quase os únicos a usar um nome, depois alguns de cada nome e, no fim, os mais ligados. A IA sabe quantos ficaram de fora. O parecer também avisa quando ficou de fora algum tão ligado quanto os da lista ou que usa um nome raro. Quando o nome é usado em muitos arquivos, o parecer não avisa.
- Sem a versão anterior, o parecer não diz se o defeito é novo, e a AXIOM não sabe o que mudou para cobrar cada lugar.
- É preciso ter o Claude Code instalado e abrir o painel com `AXIOM_AGENTS=1`.
