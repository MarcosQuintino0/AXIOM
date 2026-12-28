# Design system do painel AXIOM

Este documento diz como o painel AXIOM deve parecer, como cada peça funciona e quando usar cada uma. Vale para o [painel local](axiom.md) e para qualquer tela nova dele. Leia antes de criar ou alterar uma tela.

- **Valores:** ficam em `src/modules/axiom/design/tokens.ts`. As tabelas daqui repetem esses valores e um teste reprova diferenças.
- **Peças:** ficam em `src/modules/axiom/design/components.ts`. As telas usam as peças e não criam estilo próprio.
- **Decisão:** o motivo desta organização está no [ADR 0069](arquitetura/decisoes/0069-design-system.md).
- **Segunda versão:** as quatro paletas e as peças com prefixo `v2-` estão no [guia visual da V2](design-system-v2.md). As tabelas de cor daqui são da paleta Azul, a padrão.

## Princípios

1. **O que passou fica quieto. O que falhou aparece.** A maior parte dos testes passa. Se tudo brilha, nada chama atenção.
2. **Primeiro o que precisa de decisão.** Em listas e resumos, a ordem é reprovado ou falhou, inconclusivo ou sem leitura, em execução, pendente e aprovado.
3. **Falta de informação não é sucesso.** Sem leitura, sem versão e interrompido têm aparência própria. Nunca use verde ou espaço vazio no lugar.
4. **A prova vem antes da explicação.** Mostre esperado e observado lado a lado. O texto vem depois.
5. **A cor nunca trabalha sozinha.** Toda situação tem ícone e palavra. No histórico, a falha também é mais alta.
6. **Uma tela, uma ação principal.** O restante é secundário.
7. **Familiar é melhor que diferente.** Menu lateral, tabela, botão e campo funcionam como em qualquer painel profissional. Não use metáforas visuais.

## Logo

O sinal de “passou” é a perna esquerda do A. A outra perna completa a letra.

| Regra | Valor |
| --- | --- |
| Área livre em volta | Metade da altura do símbolo |
| Tamanho mínimo do símbolo | 16 px |
| Tamanho mínimo do símbolo com o nome | 24 px de altura no símbolo |
| Altura do nome | 57% da altura do símbolo |
| Distância entre símbolo e nome | 42% da altura do símbolo |
| Cores | Perna esquerda em `action`, perna direita e nome em `text` |
| Versão de uma cor | Tudo em `text`, ou tudo em branco sobre fundo escuro |

Use o símbolo com o nome no menu e em documentos. Use só o símbolo no ícone da aba e em espaços menores que 120 px de largura.

Não gire, não incline, não troque as cores das pernas, não aplique sombra ou degradê e não use o símbolo como ícone de “passou”.

## Cores

Use o nome do papel, nunca o código da cor. No CSS, cada papel é uma variável, como `var(--action)`.

### Base

| Papel | Escuro | Claro | Quando usar |
| --- | --- | --- | --- |
| `canvas` | #13151F | #F6F7FB | Fundo da página e dos campos de texto |
| `rail` | #1C1F2D | #FFFFFF | Fundo do menu lateral |
| `panel` | #1C1F2D | #FFFFFF | Fundo dos painéis de conteúdo |
| `raised` | #252A3D | #F4F4FC | Área interna de um painel, avisos neutros e linha sob o mouse |
| `line` | #33394C | #E1E4ED | Separação entre linhas e borda de painel. É decorativa |
| `line-strong` | #505977 | #C7CCDC | Borda do botão secundário da V2, do cartão sob o mouse e do dia sem leitura |
| `control` | #676D7E | #838B9C | Borda de botão secundário, campo e opção |
| `text` | #F1F1FA | #1C2035 | Texto principal |
| `text-sub` | #C6CCDF | #465167 | Resumo do chamado, item do menu e texto entre o principal e o de apoio |
| `text-muted` | #B2BACF | #576279 | Datas, códigos e texto de apoio |

### Marca e ação

| Papel | Escuro | Claro | Quando usar |
| --- | --- | --- | --- |
| `action` | #B6B2FF | #5544D4 | Botão principal, link, foco do teclado e perna esquerda da logo |
| `on-action` | #1C1F2D | #FFFFFF | Texto sobre `action` |
| `accent` | #9993FF | #6254E5 | Contorno de foco dos blocos de uma investigação |
| `progress` | #9993FF | #6254E5 | Barra e ícone de andamento. No Âmbar escuro é azul, para não parecer seleção |
| `selected` | #342F5B | #EFEDFF | Item atual do menu e opção marcada |
| `tint` | #303455 | #EEF0FC | Fundo do ícone de uma automação |
| `dim` | #3D435B | #E1E6EE | Trilho de barra, contador e dia sem execução no calendário |

`action` nunca significa “passou”. Ele diz “você pode clicar aqui”.

### Resultado

Cada resultado tem até quatro papéis. `fill` pinta barras. `text` escreve. `surface` é o fundo. `line` é a borda da faixa de reprovação.

| Papel | Escuro | Claro | Quando usar |
| --- | --- | --- | --- |
| `pass-fill` | #3CA887 | #4CB996 | Barra de execução que passou |
| `pass-text` | #72DBAF | #117856 | Texto e ícone de passou e aprovado |
| `pass-surface` | #27373E | #E7F2EE | Fundo da etiqueta de passou |
| `fail-fill` | #FF8697 | #E75365 | Barra de execução que falhou |
| `fail-text` | #FF91A1 | #BA3246 | Texto de falha, valor divergente e erro de campo |
| `fail-surface` | #3A2E3C | #F8EBED | Fundo de falha e da faixa de reprovação |
| `fail-line` | #6B4756 | #E7B7BE | Borda da faixa de reprovação |
| `warn-fill` | #F5C670 | #986009 | Barra de inconclusivo ou sem leitura |
| `warn-text` | #F5C670 | #986009 | Texto de inconclusivo, sem leitura e interrompido |
| `warn-surface` | #383536 | #F5EFE6 | Fundo de atenção |
| `run-fill` | #5C88ED | #5C88ED | Barra em execução |
| `run-text` | #93BAFF | #245DB6 | Texto e etapa em execução |
| `run-surface` | #2B3348 | #E9EFF8 | Fundo de em execução |
| `idle-fill` | #676D7E | #838B9C | Barra de pendente ou cancelado |

### Regras de cor

| Faça | Não faça |
| --- | --- |
| Pinte de vermelho só o valor que divergiu | Pintar a linha inteira ou o painel inteiro |
| Use a faixa de reprovação uma vez, no topo da tela | Repetir a faixa em cada item |
| Use texto em `text` dentro de faixas coloridas longas | Escrever parágrafos em vermelho ou amarelo |
| Mantenha número e palavra junto das barras | Deixar `pass-fill` ou `warn-fill` como única informação |

Texto precisa de contraste mínimo de 4,5 para 1. Bordas de controles e barras de falha, execução e pendência precisam de 3 para 1. Os pares permitidos estão em `textPairs` e `shapePairs` e são medidos por teste nas quatro paletas, nos modos claro e escuro. `pass-fill` e `warn-fill` ficam abaixo de 3 no tema claro e por isso sempre acompanham um texto.

## Tipografia

A interface inteira usa Hanken Grotesk. JetBrains Mono aparece só em conteúdo que se copia de um sistema, como commit, endereço, consulta e nome de projeto na tela Repositórios. As duas têm licença livre e são servidas pelo próprio painel, sem acesso à internet.

| Passo | Tamanho | Linha | Peso | Quando usar |
| --- | --- | --- | --- | --- |
| `title` | 28 | 36 | 700 | Título da página, uma vez por tela. Também valores em destaque e o resultado do parecer |
| `heading` | 20 | 28 | 700 | Estado do fluxo em execução |
| `section` | 18 | 24 | 600 | Título de painel |
| `item` | 16 | 24 | 600 | Título dentro de um painel e nome de um item em destaque |
| `body` | 15 | 22 | 450 | Texto, tabela, campo, menu e botão |
| `support` | 14 | 20 | 450 | Explicação curta, link de painel e rodapé |
| `label` | 13 | 18 | 600 | Cabeçalho de tabela, etiqueta e detalhe na segunda linha |

O código usa 13 por 20, com peso 500.

- **Pesos:** 450 para ler, 600 para identificar e 700 para o que decide. Não use outros pesos.
- **Espaço entre letras:** −0,02em em `title` e `heading`. Zero no restante.
- **Números:** sempre com largura fixa, por `tabular-nums`. Em tabela, alinhe à direita os valores comparáveis. IDs e horários ficam à esquerda.
- **Largura do texto:** no máximo 72 caracteres por linha.
- **Maiúsculas:** só no começo da frase e em nomes próprios. Não escreva palavras inteiras em maiúsculas.
- **Texto longo:** título e nome quebram linha. Commit e endereço podem quebrar em qualquer ponto. Não corte texto com reticências.
- **Itálico e sublinhado:** itálico não é usado. Sublinhado é só para link dentro de tabela ou texto.

## Espaço e forma

Os espaços são 4, 8, 12, 16, 20, 24, 32 e 48 px.

| Espaço | Onde |
| --- | --- |
| 4 | Entre título e detalhe do mesmo item |
| 8 | Entre ícone e texto, e entre opções |
| 12 | Entre botões vizinhos e dentro de avisos |
| 16 | Entre blocos do mesmo painel e nas linhas de tabela |
| 20 | Entre painéis |
| 24 | Borda interna do painel |
| 32 | Borda lateral da página |
| 48 | Fim da página |

| Canto | Valor | Onde |
| --- | --- | --- |
| `mark` | 3 px | Barras de histórico |
| `tag` | 6 px | Etiqueta de situação |
| `control` | 8 px | Botão, campo, opção, aviso e item do menu |
| `panel` | 12 px | Painel e faixa |

Não há sombras. A profundidade vem da diferença entre `canvas`, `panel` e `raised`. Não coloque um painel dentro de outro. Para separar conteúdo dentro do painel, use linha ou espaço.

### Grade da página

| Parte | Medida |
| --- | --- |
| Menu lateral | 222 px, e 202 px até 1250 px de largura |
| Conteúdo | Até 1520 px |
| Coluna de apoio | De 300 a 340 px, à direita |
| Coluna principal | O restante, com no mínimo 520 px |

- **Acima de 1050 px:** menu fixo à esquerda e duas colunas quando houver apoio.
- **De 741 a 1050 px:** menu recolhido em um botão. A coluna de apoio desce.
- **Até 740 px:** uma coluna, borda lateral de 16 px e tabelas que rolam dentro do painel. A coluna do resultado fica visível sem rolar.

A página nunca rola para o lado. Botão, campo e item de menu têm no mínimo 44 px de altura. Link dentro de tabela tem no mínimo 24 px.

## Ícones

Linha de 1,7 px, pontas redondas, grade de 24 px e cor herdada do texto. Use 18 px ao lado de texto, 15 px em etiqueta e 28 px em estado vazio. O ícone é decorativo quando há texto ao lado. Um botão só com ícone precisa de nome acessível.

Um ícone tem um único significado. `check` é resultado confirmado. `x` é falha. `ask` é inconclusivo ou hipótese. `sync` é leitura ou execução. `clock` é pendente. `lock` é limite de permissão. `term` é automação. `layers` é o Knowledge Core. As telas da V2 usam ícones da coleção Lucide, copiados para `design/lucide.ts` com a licença ao lado. Não use emoji nem uma terceira coleção.

## Componentes

### Botão

| Tipo | Quando usar |
| --- | --- |
| Principal | A ação que faz a tarefa andar. No máximo um por área de decisão |
| Secundário | Ação útil que não é o próximo passo, como Exportar registro |
| Discreto | Preferência, como trocar o tema |
| Interromper | Cancelar uma execução em curso |

Tem 44 px de altura, 16 px nas laterais e canto `control`. O texto começa com verbo e diz o resultado, como “Abrir parecer”. Não use “OK”, “Clique aqui” ou “Enviar”. Quem leva a outra página é link com aparência de botão. Quem muda algo é botão de formulário.

Estados: normal, mouse, foco, pressionado e indisponível. O foco é um contorno de 3 px em `action`, com 2 px de distância. Quando uma ação está indisponível, explique o motivo ao lado.

### Etiqueta de situação

Mostra o estado de um item. Não é clicável.

| Situação | Tom | Ícone | Origem |
| --- | --- | --- | --- |
| Passou | pass | check | Pipeline |
| Falhou | fail | x | Pipeline |
| Aprovado | pass | check | Parecer |
| Sem divergência | pass | check | Verificações autorizadas de um chamado real. Não aprova o chamado |
| Reprovado | fail | x | Parecer |
| Diverge | fail | x | Verificação |
| Inconclusivo | warn | ask | Parecer e verificação |
| Em execução | run | sync | Pipeline e fluxo |
| Em pausa | warn | pause | Fluxo |
| Interrompido | warn | pause | Fluxo que não terminou |
| Erro | fail | warn | Fluxo que não conseguiu executar |
| Cancelado | idle | dash | Fluxo e pipeline |
| Pendente | idle | clock | Chamado e pipeline |
| Sem leitura | warn | warn | Fonte que não respondeu |

Estados do GitLab sem linha própria usam as mesmas peças: ignorado (`dash`) e manual (`clock`) em tom `idle`. Criado, preparando, agendado e aguardando recurso contam como pendente.

A etiqueta recebe o domínio: `pipeline`, `run` (parecer e fluxo), `check` (verificação) ou `source` (fonte). Em fontes, use o que a leitura comprovou: lido, conectado, respondendo, pronto ou ativado em tom `pass`, parcial em `warn`, desativado e não testado em `idle`. Pronto quer dizer que a configuração local é válida. Uma fonte só aparece como respondendo depois de uma leitura que comprove isso.

Passou e falhou são de automação. Aprovado e reprovado são de parecer. Não misture. Uma situação desconhecida aparece com o texto recebido, em tom `idle`.

As investigações da simulação têm três domínios próprios. `mission` diz como está a execução, `case` diz como está um cenário e `advice` diz o que aconteceu com uma sugestão de agente. O resultado de QA continua no domínio `run` e aparece separado do andamento.

| Situação | Tom | Ícone | Origem |
| --- | --- | --- | --- |
| Na fila | idle | clock | Investigação |
| Executando | run | sync | Investigação |
| Recuperando | warn | sync | Investigação |
| Em pausa | warn | pause | Investigação |
| Encerrada | idle | dash | Investigação |
| Cancelada | idle | dash | Investigação |
| Erro | fail | warn | Investigação |
| Pendente | idle | clock | Cenário |
| Em execução | run | sync | Cenário |
| Falha em análise | warn | warn | Cenário que falhou uma vez e aguarda reprodução |
| Aguarda regra | warn | ask | Cenário |
| Passou | pass | check | Cenário |
| Falhou | fail | x | Cenário |
| Inconclusivo | warn | ask | Cenário |
| Simulada | idle | dash | Sugestão |
| Pedida | run | sync | Sugestão |
| Recebida | idle | doc | Sugestão |
| Falhou | fail | x | Sugestão |
| Interrompida | warn | pause | Sugestão com resposta perdida |

Regras do Knowledge Core e permissões não são pipeline, parecer, verificação nem fonte. Elas usam a mesma forma, com estas palavras:

| Situação | Tom | Ícone | Origem |
| --- | --- | --- | --- |
| Aprovada | pass | check | Regra com revisão confirmada e atual |
| Hipótese | run | ask | Regra sem aprovação |
| Divergência | warn | warn | Regra contestada ou em conflito |
| Proibido | idle | lock | Regra da AXIOM para os agentes |
| Bloqueado | idle | lock | Trava lida no Git de um clone |
| Permitido | warn | warn | Git de um clone sem trava |
| Não comprovada | warn | clock | Condição de isolamento sem prova |

Proibido e Bloqueado não são sinônimos. Proibido é uma regra que o agente deve seguir. Bloqueado é o que o Git recusa. Nunca use um para sugerir o outro.

### Resumo proporcional

Barra dividida pela quantidade de cada situação, com número e palavra embaixo. Aparece só em Investigações de um produto, na contagem de chamados. A ordem é a do princípio 2. Situação com zero itens não aparece.

### Histórico de execuções

Dez barras, da mais antiga à mais recente. Falha ocupa a altura toda, 28 px. Passou e em execução ocupam metade. Ausência de execução é um traço de 4 px. O componente tem um texto equivalente para leitor de tela. Use para comparar automações. Quando as execuções têm data, cada barra abre a sua execução, mostra data e resultado ao passar o mouse ou focar, e as datas das pontas ficam embaixo. Para valores contínuos, como tempo, use um gráfico. A legenda aparece só em Automações.

Execução sem resultado, como pendente ou cancelada, não apaga uma falha anterior e não conta como falha. A ordem vem do número da execução, porque repetir uma execução antiga muda a data dela. A falha é contada por branch e a tela diz qual é.

### Comparação de valores

Três blocos: esperado, observado e repetição. Só o que divergiu fica em `fail-surface`. O valor usa o passo `title`. Use em toda verificação que falhou. A que passou fica em uma linha simples, com a etiqueta.

### Etapas do fluxo

As oito etapas em ordem. Concluída tem `check`. Atual tem número e contorno em `run-text`. Futura tem número em `text-muted`. A etapa que está sendo lida fica em destaque. Só etapas concluídas são clicáveis. Em tela estreita, rola dentro do painel.

### Tabela

Use quando há duas ou mais colunas comparáveis. A primeira coluna identifica o item e tem peso 600. O cabeçalho usa `label`. A linha separa os itens e não há fundo alternado. Para uma lista de itens com ação, use lista com botão à direita.

Quando a primeira célula tem um link, a linha inteira abre esse item. Links e botões das outras células continuam com a própria ação. Uma linha que não abre nada não muda de cor ao passar o mouse.

Marque como `optional` a coluna que pode sair no celular. A identificação e o resultado sempre ficam. Um painel que contém só uma tabela pode dispensar o título quando o título da página já diz o mesmo.

Em listas de coisas cadastradas, como repositórios e fontes, a primeira célula tem um bloco colorido com o ícone do tipo (`tile`), o nome e uma linha de apoio (`asset`). O tipo também aparece escrito. A última coluna leva uma seta (`rowArrow`) e um título só para leitor de tela (`quiet`).

### Pares de nome e valor

Nome em `text-muted` à esquerda e valor com peso 600 à direita. Use para até seis dados curtos. Acima disso, use tabela.

### Campo e opção

O nome fica acima do campo. A ajuda fica abaixo. O erro troca a ajuda, usa `fail-text` e diz como corrigir. O texto dentro do campo vazio é só um exemplo e não substitui o nome. Opções exclusivas aparecem em lista, com título e consequência de cada uma, quando a escolha muda custo, privacidade ou resultado.

### Filtro

Links em sequência, com nome e quantidade. O filtro atual tem borda em `action` e fundo `selected`. O filtro fica no endereço da página, por isso sobrevive a sincronizar e a voltar. Use quando a lista tem situações que a pessoa quer isolar.

### Abas e busca

As abas separam duas visões do mesmo assunto, como Regras e Fontes. Cada uma tem endereço próprio e mostra a quantidade total, que não muda com a busca. Não use abas para etapas nem para filtrar situações.

Há duas buscas. `searchBox` esconde itens que já estão na página. `searchForm` envia o texto ao painel, funciona sem JavaScript e fica no endereço. Use a segunda quando a lista pode ser longa ou quando o resultado precisa de endereço próprio.

### Log e progresso

O log mostra texto escrito por uma máquina, em fonte de código e rolagem própria. O progresso mostra quantas partes terminaram de algo em execução, sempre junto do número em palavras. Não use progresso para estimar tempo.

### Marca de simulado

Todo chamado criado pela simulação leva a etiqueta Simulado, com ícone, na lista, no chamado, no fluxo e no parecer.

### Peças das investigações

| Peça | Quando usar |
| --- | --- |
| Cabeçalho com contexto (`contextHeader`) | A linha abaixo do título leva a outra tela, como o chamado |
| Valores lado a lado (`figures`) | Poucos dados curtos, com o nome em cima |
| Leitura (`readout`) | Parágrafos com nome que a pessoa lê antes de decidir |
| Cartões de esforço (`effortCards` e `effortNote`) | Escolha que muda tempo e equipe. Usa opção nativa e funciona sem JavaScript |
| Lista de opções (`selectField`) | Escolha entre poucos clientes. A opção indisponível aparece com o motivo na tela |
| Partes concluídas (`segments`) | Cenários concluídos, sempre com o número escrito |
| Etapas em coluna (`phaseList`) | As fases de uma investigação. Só a concluída é link |
| Esperado e observado (`expectation`) | Frases de evidência. Só a divergência fica em `fail-surface` |
| Decisão (`decision`) | Fim de um painel, com a saída à esquerda e as ações à direita |

Telas que se atualizam sozinhas não têm campo de texto nem texto recolhido. A etapa, a aba e o cenário consultados ficam no endereço. Agente simulado é sempre escrito como simulado.

### Painel, aviso e faixa

| Peça | Quando usar |
| --- | --- |
| Painel | Agrupar um assunto que tem título |
| Aviso | Uma informação que muda como ler a tela. Fica junto do que explica e pode ter um link para resolver |
| Faixa | O resultado principal da tela, uma vez, no topo |
| Declaração | Como interpretar o item aberto, em um título e uma frase. É mais discreta que a faixa e as duas não aparecem juntas |
| Texto recolhido | O registro completo de algo que a tela já resume. Nunca esconda nele uma pendência ou um erro |

### Menu

Quatro itens: Painel, Investigações, Biblioteca e Repositórios. Configurações fica no rodapé, com a engrenagem. O seletor de produto fica acima deles. Trocar de produto troca o endereço, os repositórios, os chamados e o histórico de uma vez. O item atual tem fundo `selected`, texto em `action`, peso 700 e `aria-current`. Uma página nova entra em um item existente. Um quinto item exige revisão deste documento.

Chamados, Automações, Execuções e Pareceres não têm item próprio. Eles abrem pelo Painel, por Investigações ou por Configurações, em Registros completos. O número ao lado de Investigações conta o que espera uma decisão.

A linha do topo mostra o nome da seção, o botão de modo claro ou escuro e, no Painel, a hora da última leitura. A paleta fica só em Configurações. Uma página interna traz no conteúdo o link de volta para a página acima.

### Calendário de automações

Uma linha por automação e um quadrado por dia, nos últimos 30 dias. O quadrado mostra o resultado da execução mais recente do dia. Dia sem execução e dia que não foi lido têm aparência e nome diferentes. O dia com uma execução abre a execução. O dia com várias abre a lista delas. O Tab para uma vez em cada automação e as setas percorrem os dias.

### Vazio, carregando e erro

- **Vazio:** diz o que falta e oferece o próximo passo.
- **Carregando:** diz o que está sendo lido. Blocos em `raised` ocupam o lugar do conteúdo.
- **Erro:** diz o que não funcionou, o que continua confiável e como resolver. Não mostra detalhe técnico nem segredo.
- **Dado antigo:** nunca aparece como atual. Mostre a hora da última leitura.

## Texto da interface

Escreva em português simples, com frases curtas. Diga o fato, depois o que fazer.

| Use | Evite |
| --- | --- |
| Automação | Suíte, projeto de testes |
| Execução | Pipeline, run, job |
| Chamado | Ticket, item, card |
| Parecer | Relatório final, veredito |
| Verificação | Probe, check, asserção |
| Esperado e observado | Expected e actual |
| Sem leitura | N/A, vazio, traço |

- **Data:** “Hoje, 14:25”, “Ontem, 17:40” e, antes disso, “12/12/2026, 09:10”.
- **Quantidade:** concorda com o número, como “1 critério” e “3 critérios”.
- **Certeza:** “quebrou entre 12:32 e 13:32” é um fato do histórico. “Foi causado por” exige prova.
- **IA:** uma sugestão de IA é sempre identificada e nunca aparece como evidência.

## Movimento

O movimento só informa mudança de estado. Transições têm de 150 a 200 ms. O ícone de execução gira enquanto há trabalho em curso. Não há animação de entrada. Com movimento reduzido no sistema, tudo fica parado e continua compreensível.

## Acessibilidade

- Todo o painel funciona só com o teclado, com foco visível.
- Cada tela tem um `h1`. Os títulos não pulam nível.
- Histórico, barras e etapas têm texto equivalente.
- A atualização do fluxo não tira o foco nem apaga o que a pessoa digitou.
- Os dois temas têm a mesma informação e o mesmo contraste mínimo.

## Mapa de telas

| Tela | Pergunta que responde | Peça principal |
| --- | --- | --- |
| Painel | O que chegou e como estão as automações? | Cartões de chamado e calendário de 30 dias |
| Chamados | Em que chamado trabalho? | Tabelas por situação |
| Simular chamado | Como ensaio a chegada de um chamado? | Cenários e formulário |
| Chamado | O que foi pedido e o que será verificado? | Verificações e início do fluxo |
| Fluxo | Em que etapa está? | Etapas e verificações |
| Parecer | Posso aprovar? | Faixa e comparação de valores |
| Investigações de um produto | O que precisa de mim e o que já foi testado? | Lista de pendências e resultados por dia, com filtro |
| Automações | Quais testes estão saudáveis? | Histórico de execuções |
| Automação | Desde quando este teste falha? | Histórico com datas |
| Execuções | O que está rodando e o que quebrou? | Lista por dia, com filtro |
| Execução | O que falhou e por quê? | Comparação de valores, testes, jobs e log |
| Dia de uma automação | O que rodou neste dia? | Lista de execuções e troca de dia |
| Configurações | Como ajusto o painel? | Paletas, modo e atalhos |
| Produtos | Em que produto estou? | Lista de produtos |
| Biblioteca | O que se sabe sobre cada módulo? | Módulos com resumo que abre no lugar, e busca |
| Lista de regras | Que regras existem e de onde vêm? | Abas Regras e Fontes, com busca |
| Regra | Posso usar esta regra como resultado esperado? | Declaração, regra e comportamento observado |
| Repositórios | O que os agentes podem fazer em cada um e o que está travado? | Lista de repositórios |
| Adicionar repositório | Como ligo um repositório a este produto? | Formulário |
| Permissões | Quais são as regras e a trava deste repositório? | Tabela por ambiente e escolha por ação |
| Isolamento | O que falta para editar a cópia de performance? | Declaração e condições |
| Conexões | O que a AXIOM consegue ler e quem ajuda? | Painel por fonte |
| Personalizar agentes | Quem vai investigar este chamado? | Cartões de esforço e listas de opções |
| Investigações | O que está rodando e o que espera? | Tabela com andamento e resultado separados |
| Investigação | Em que etapa está e o que já se sabe? | Abas, etapas e evidência |
| Orientar o agente | O que o agente ainda deve conferir? | Campo de texto |
| Dúvida sobre a regra | Que expectativa vale nesta investigação? | Leitura das fontes e decisão |
| Adicionar revisão | Vale gastar uma segunda conferência? | Leitura e decisão |
| Relato e Release Note | O que será publicado e foi confirmado? | Prévia, aprovação e comprovante |
| Reteste | A correção foi verificada? | Faixa e comparação entre tentativas |
| Fontes do Mercado Demo | Que mudanças e regras foram consultadas? | Listas de commits e regras |

No Mercado Demo, Painel, Chamados, Chamado, Investigações, Biblioteca e Regra usam as mesmas perguntas com os dados da simulação.

Duas telas não respondem à mesma pergunta. Se isso acontecer, junte as duas.

## Como evoluir

1. **Procure uma peça pronta.** Se ela resolve com outro texto, use.
2. **Precisa de uma variação?** Acrescente à peça existente, com o motivo e o “quando usar” neste documento.
3. **Precisa de uma peça nova?** Só quando duas telas forem usar, ou quando a informação não couber em nenhuma peça atual.
4. **Precisa de uma cor nova?** Primeiro diga que significado novo ela tem. Sem significado novo, use um papel existente. Inclua os dois temas e o par de contraste.
5. **Mudou um valor?** Altere `tokens.ts` e a tabela daqui no mesmo PR.
6. **Mudou um princípio ou removeu uma peça?** Registre um ADR.

### Conferência antes do PR

- [ ] A tela responde a uma pergunta e tem uma ação principal.
- [ ] O que precisa de decisão aparece primeiro.
- [ ] Vazio, erro, sem leitura e texto longo foram vistos.
- [ ] Tema claro, tema escuro, 1440 px e 390 px foram vistos.
- [ ] A página funciona só com o teclado.
- [ ] Nenhuma cor, tamanho ou canto foi escrito fora dos tokens.
- [ ] Este documento foi atualizado, se alguma regra mudou.
