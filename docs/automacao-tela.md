# Automação de tela

Cria testes de tela em Playwright para qualquer sistema web, a partir de um chamado, de uma tela, de uma mudança ou de uma regra. A [skill qa-automatizar-tela](../skills/qa-automatizar-tela/SKILL.md) conduz o trabalho e o comando `qa automation web` cria, confere e prova a suíte. Testes de API seguem na [automação de API](automacao-api.md).

## A regra vem antes da tela

Um teste verde que congela um defeito é pior do que não ter teste. Por isso, o que a tela ou o código fazem hoje serve para localizar campos e preparar dados, mas nunca para decidir o resultado esperado. O esperado vem de um documento, chamado, pedido ou resposta, com o trecho copiado da fonte.

| Situação | Resultado |
|---|---|
| A regra diz X e o sistema faz Y | O teste espera X, fica vermelho e o defeito é registrado |
| A regra não fala do assunto | Vira pergunta. Nenhum teste afirma o comportamento atual |
| Duas fontes discordam | Vira pergunta com as duas citações |

## Começar

```sh
qa automation web create ./suite-loja loja --endereco http://127.0.0.1:3000
cd suite-loja
npm install
qa automation web check .
qa automation web prove .
```

`create` recusa pasta ocupada. `--endereco` grava o endereço local padrão, para a suíte rodar sem variáveis. Ambiente de teste em outro host vai no `.env`, em `QA_BASE_URL` e `QA_HOSTS_DE_TESTE`. Com `--com-banco`, inclui o apoio para PostgreSQL. A suíte criada não depende do kit para rodar: o script `testar` dela basta.

## Como a suíte é organizada

| Caminho | Conteúdo |
|---|---|
| `plano.json` | Fontes, regras com trecho literal, casos, perguntas, defeitos e o que ficou sem teste |
| `docs/fontes/` | Cópia fiel dos documentos e do pedido que sustentam as regras |
| `docs/sistema.md` | O que é preciso saber para rodar e manter |
| `tests/` | Um assunto por arquivo, com condição, efeito e ID no título |
| `src/telas/` | Localizadores e ações. A conferência fica no teste |
| `src/massa/` | Criação e limpeza dos dados de cada teste |
| `src/suporte/` | Acesso, ambiente, registro das chamadas e mecanismo da prova |
| `ferramentas/mapa.ts` | Mostra papéis, nomes e chamadas de uma tela sem abrir o HTML inteiro |

## Conferir

`qa automation web check` lê a suíte sem executá-la. Ele bloqueia, entre outros pontos, trecho que não está na fonte, código ou tela usados como fonte, caso sem teste, teste sem caso, teste pulado ou focado, espera por tempo fixo e conferência que não compara nada. Avisa quando o trecho corta a frase da fonte ou quando dois testes médios são iguais. O lint da suíte, que roda na prova, recusa também clique forçado, conversão forçada de tipo e recusa que aceitaria um erro 500.

## Provar

`qa automation web prove` só aprova a entrega quando as três etapas passam:

1. **Conferência** do plano, dos tipos e do lint.
2. **Três rodadas**, com a ordem embaralhada nas duas últimas. Os resultados precisam ser iguais. Vermelho só é aceito em caso ligado a um defeito declarado.
3. **Sabotagem.** O comando grava as chamadas de cada teste e repete o teste com um erro simulado: a gravação não acontece, um campo volta trocado, uma falha aparece como sucesso, a lista vem vazia, a falha simulada pelo teste não ocorre. O teste precisa acusar. Depois que um teste acusa um erro, a prova só insiste nos pontos essenciais dos casos críticos que ninguém acusou ainda.

A sabotagem acontece no navegador da suíte e só alcança endereços locais e os hosts de `QA_HOSTS_DE_TESTE`. O código do sistema não muda, mas um campo trocado é gravado de verdade no ambiente de teste, no registro que o teste criou. Por isso a limpeza usa o ID, e não o nome digitado.

| Veredito | Significado |
|---|---|
| `pronto` | Tudo passou e as sabotagens essenciais foram acusadas |
| `pronto-com-defeitos` | O mesmo, com testes vermelhos ligados a defeitos declarados |
| `parcial` | Nada de errado em uma execução incompleta. Não vale como entrega |
| `reprovado` | Há motivo a resolver, listado com o caso e a correção |

A prova repetida começa pelos casos que falharam ou mudaram e para ali se algum continuar errado. A entrega sempre exige a prova completa.

O resumo fica em `evidencias/prova.json`. `--casos ID,ID` e `--so rodadas` servem para iterar e devolvem `parcial`. O resumo também mostra o erro visto em cada defeito declarado e toda sabotagem que o autor aceitou, com o motivo.

Caso crítico que nenhuma sabotagem alcança reprova a prova, até que o plano explique por quê.

## Revisão por outro agente

Antes da prova completa, a skill pede uma leitura independente, com perguntas separadas sobre a regra e sobre o código. O revisor aponta e o autor corrige. O papel é definido pela função, sem fixar o nome de um modelo:

| Papel | Escolha |
|---|---|
| Autor | O modelo da sessão |
| Revisor | O modelo econômico disponível no cliente, esforço baixo ou médio, em contexto novo e somente leitura |

O revisor recebe a suíte e as fontes, sem a conversa do autor. Sem subagentes no cliente, abra uma sessão nova com o texto de [revisor](../skills/qa-automatizar-tela/references/revisor.md).

## Banco de dados

Prefira a API. O apoio opcional separa leitura, em transação somente leitura, de gravação, que exige a quantidade esperada de linhas e desfaz tudo se ela não bater. Veja [banco](../skills/qa-automatizar-tela/references/banco.md).

## Limites

- A prova mede a força contra erros vistos na rede. Um erro que só existe no desenho da tela depende das conferências do teste e da revisão.
- Página renderizada no servidor, sem chamadas de dados, recebe menos sabotagens.
- Escrita por WebSocket não é sabotada.
- Um identificador enviado pela tela só é trocado por outra opção de uma lista ou grupo nativo. A escolha em lista personalizada depende da conferência do teste.
- Telas abertas com `browser.newContext()` dentro do teste não são sabotadas.
- O comando não confirma que a fonte está atualizada nem quem a aprovou.
