# Guia visual da V2 do painel AXIOM

Este guia ensina a criar e alterar telas da segunda versão do painel sem perder o visual aprovado. Ele traz a receita de cada peça, os estados obrigatórios, os textos e o roteiro de conferência.

O [design system](design-system.md) continua sendo o documento oficial dos valores da paleta original. Este guia acrescenta as quatro paletas, as peças com prefixo `v2-` e o desenho das investigações. O motivo das escolhas está no [ADR da V2](arquitetura/decisoes/2026-12-25-design-v2.md).

## Como ler este guia

Cada afirmação tem uma destas três origens. Não troque uma pela outra.

| Marca | O que significa | Onde conferir |
| --- | --- | --- |
| **Código** | Existe uma função, um token ou uma classe com esse nome | Arquivo citado em `src/modules/axiom/` |
| **Diretriz** | Regra aprovada pelo proprietário. A tela precisa cumprir | Este guia e o ADR |
| **Referência** | Aparência do protótipo aprovado. Orienta o desenho e não prova que a tela foi entregue | Capturas do protótipo |

Uma receita descreve como a peça deve ser. Ela não garante que toda tela já a usa. Antes de dizer que algo está pronto, abra a tela e siga a [conferência](#roteiro-de-conferência).

O protótipo tinha dados inventados, temporizador e estado no navegador. Nada disso entra na plataforma. Copie proporção, cor, ícone e hierarquia. Os dados vêm sempre do servidor.

### Onde fica cada coisa

| Assunto | Arquivo em `src/modules/axiom/` |
| --- | --- |
| Cores, paletas, pares de contraste, fontes | `design/tokens.ts` |
| Variáveis CSS e regras básicas | `design/styles-base.ts` |
| Menu, barra superior e margens | `design/styles-layout.ts` |
| Peças gerais da V2 | `design/v2.ts` e `design/styles-v2.ts` |
| Chamados, calendário e página de execução | `design/styles-v2-panel.ts` |
| Biblioteca e Configurações | `design/styles-v2-pages.ts` |
| Mapa de cobertura | `views/coverage-*.ts`, `design/styles-coverage.ts` e `design/coverage-script.ts` |
| Investigação e resultado | `design/v2-detail.ts` e `design/v2-detail-styles.ts` |
| Atualização da investigação sem perder o foco | `design/v2-detail-script.ts` |
| Ícones e licença | `design/lucide.ts` e `design/lucide-license.txt` |
| Nomes das situações | `design/status.ts` |

As telas importam as peças gerais de `design/components.ts` e as da investigação de `design/v2-detail.ts`.

## Princípios

1. **Decidir primeiro.** O que espera a pessoa vem antes do que está andando. O que terminou vem por último.
2. **Uma pergunta por bloco.** Se o título do bloco precisa de “e”, talvez sejam dois blocos.
3. **A falha aparece e o sucesso fica quieto.** Só a parte que divergiu recebe vermelho.
4. **Falta de leitura não é sucesso.** Vazio, sem leitura, sem execução e inconclusivo são coisas diferentes e têm aparências diferentes.
5. **Quem disse e quem fez ficam separados.** O texto do agente é opinião. O registro do laboratório é prova.
6. **A cor confirma. A palavra informa.** Toda situação tem ícone e texto.
7. **Trocar a paleta não troca o significado.** Vermelho continua sendo falha e azul continua sendo execução.
8. **A tela não se mexe sozinha.** Uma atualização não rouba o foco, não apaga um rascunho e não fecha o que a pessoa abriu.

## Temas

Há quatro paletas, cada uma com modo escuro e claro. São oito combinações, e toda tela precisa funcionar em todas. **Código:** `dark` e `light` são o Azul. `paletteChanges` guarda só o que Lagoa, Âmbar e Orquídea mudam.

| Paleta | Valor em `data-palette` | Caráter |
| --- | --- | --- |
| Azul | `azul` | Original e padrão. Fundo azulado e ação violeta |
| Lagoa | `lagoa` | Fundo verde-azulado e ação turquesa |
| Âmbar | `ambar` | Fundo neutro e ação dourada. No escuro, o progresso é azul |
| Orquídea | `orquidea` | Fundo arroxeado e ação rosa |

O modo escuro é o padrão. O modo claro é a classe `light` em `<html>`, e a paleta é o atributo `data-palette` no mesmo elemento:

```html
<html lang="pt-BR" class="light" data-palette="lagoa">
```

As preferências ficam só no navegador, em `localStorage`, e nunca vão ao servidor:

| Chave | Valores |
| --- | --- |
| `axiom` | `light` ou `dark` |
| `axiom-palette` | `azul`, `lagoa`, `ambar` ou `orquidea` |

Ao ler, aceite apenas os valores da lista. Qualquer outro valor, ou um navegador sem armazenamento, resulta em Azul escuro. Aplique a preferência antes da primeira pintura, no script com nonce do `<head>`, para a página não piscar.

### Por que o progresso do Âmbar é azul

No Âmbar escuro, o dourado já marca botão, link, seleção e etapa atual. Uma barra dourada ao lado disso pareceria mais um item selecionado. O azul separa andamento de escolha. Por isso existe o token `progress`, usado na barra e no ícone que gira. Nunca escreva uma exceção para o Âmbar na tela. Use `var(--progress)`.

### Valores que dão identidade às paletas

As tabelas abaixo ajudam a comparar. A fonte dos valores é `tokens.ts`, e um [teste](#teste-das-oito-combinações) reprova qualquer diferença.

Modo escuro:

| Papel | Azul | Lagoa | Âmbar | Orquídea |
| --- | --- | --- | --- | --- |
| `canvas` | #13151F | #09191E | #161616 | #1C151F |
| `panel` e `rail` | #1C1F2D | #11292F | #212121 | #291F2D |
| `raised` | #252A3D | #19383B | #322D27 | #39273B |
| `line` | #33394C | #24434A | #393938 | #433549 |
| `text` | #F1F1FA | #E0F5F4 | #F9F5EB | #FAF0F8 |
| `text-sub` | #C6CCDF | #BDD7D9 | #D9D4CA | #E3CDE0 |
| `text-muted` | #B2BACF | #9BBABC | #BCB7AC | #C6ABC4 |
| `action` | #B6B2FF | #58DED3 | #FFC568 | #F4ACE3 |
| `accent` | #9993FF | #48CDC1 | #FBB652 | #EA91D5 |
| `progress` | #9993FF | #48CDC1 | #93BAFF | #EA91D5 |
| `selected` | #342F5B | #164144 | #413421 | #4E2A47 |
| `pass-text` | #72DBAF | #A3DF8A | #72DBAF | #72DBAF |
| `fail-text` | #FF91A1 | #FF91A1 | #FF91A1 | #FF9C86 |
| `warn-text` | #F5C670 | #F5C670 | #F2DF96 | #F5C670 |
| `run-text` | #93BAFF | #93BAFF | #93BAFF | #93BAFF |

Modo claro:

| Papel | Azul | Lagoa | Âmbar | Orquídea |
| --- | --- | --- | --- | --- |
| `canvas` | #F6F7FB | #EFF7F6 | #F8F6EF | #FAF4F9 |
| `panel` e `rail` | #FFFFFF | #FFFFFF | #FFFEFA | #FFFFFF |
| `raised` | #F4F4FC | #E5F5F2 | #FCF3DE | #F7EDF7 |
| `line` | #E1E4ED | #D6E6E4 | #E9E1D3 | #EADCE9 |
| `text` | #1C2035 | #172F34 | #312716 | #322131 |
| `text-sub` | #465167 | #38565A | #554935 | #5F485E |
| `text-muted` | #576279 | #4C6869 | #6C6150 | #705A6D |
| `action` | #5544D4 | #006B74 | #8C4805 | #94366F |
| `accent` | #6254E5 | #098487 | #AC600F | #B34691 |
| `progress` | #6254E5 | #098487 | #AC600F | #B34691 |
| `selected` | #EFEDFF | #D8F3EF | #FFEDC8 | #F9E4F2 |
| `pass-text` | #117856 | #117856 | #117856 | #117856 |
| `fail-text` | #BA3246 | #BA3246 | #BA3246 | #BA3246 |
| `warn-text` | #986009 | #8F5A08 | #986009 | #8F5A08 |
| `run-text` | #245DB6 | #245DB6 | #245DB6 | #245DB6 |

No claro, só o texto de atenção muda. Lagoa e Orquídea usam um tom mais escuro, para ele continuar legível sobre `selected`.

Algumas situações mudam de tom para não se confundir com a cor da paleta. Na Lagoa escura, o verde de “passou” fica mais amarelado. No Âmbar escuro, o amarelo de atenção fica mais claro. Na Orquídea escura, o vermelho de falha fica mais alaranjado.

## Tokens

No CSS, escreva sempre `var(--nome)`. Um código de cor fora de `tokens.ts` reprova no teste de design.

### Superfícies e texto

| Token | Use em | Não use em |
| --- | --- | --- |
| `canvas` | Fundo da página, caixa interna de um bloco, campo de orientação | Fundo de bloco principal |
| `rail` | Menu e barra superior | Conteúdo |
| `panel` | Bloco, cartão, lista e calendário | Caixa dentro de outro `panel` |
| `raised` | Item sob o mouse, pelo apelido `hover` | Seleção |
| `selected` | Item atual do menu, etapa atual, módulo aberto, botão suave | Resultado de teste |
| `tint` | Quadrado com o ícone do tipo | Texto longo |
| `dim` | Contador, trilho do progresso e dia sem execução | Texto pequeno em `text-muted` sem conferir o contraste |
| `line` | Divisão entre linhas e borda de bloco | Limite de um campo |
| `line-strong` | Borda mais visível e borda de botão com contorno | Única pista de que algo é um campo |
| `control` | Limite de campo e de opção | Decoração |
| `text` | Título e conteúdo principal | |
| `text-sub` | Texto de apoio que será lido inteiro | |
| `text-muted` | Data, origem e rótulo pequeno | Erro ou pendência |

### Ação, foco e andamento

| Token | Significado |
| --- | --- |
| `action` | “Você pode clicar aqui” ou “você está aqui”. Também é a cor do foco padrão |
| `on-action` | Texto sobre `action` |
| `accent` | Contorno dos blocos da investigação que recebem foco por link interno |
| `progress` | Barra e ícone de andamento |

### Situação

Cada situação usa uma família. A classe `tone-*` escolhe a família e a peça lê `--tone-text`, `--tone-surface` e `--tone-fill`.

| Classe | Família | Significado |
| --- | --- | --- |
| `tone-pass` | `pass-*` | Conferido e correto |
| `tone-fail` | `fail-*` | Falhou ou divergiu |
| `tone-warn` | `warn-*` | Precisa de atenção, falta regra ou falta leitura |
| `tone-run` | `run-*` | Em execução |
| `tone-idle` | `idle-fill`, `text-muted` e `raised` | Parado, na fila ou fora do escopo |

### Apelidos

`--hover`, `--bar-pass`, `--bar-fail` e `--bar-run` são segundos nomes de `raised`, `pass-fill`, `fail-fill` e `run-fill`. Eles são resolvidos na raiz da página. Dentro de uma amostra de outra paleta (`.v2-sample`), use o nome original do token. O apelido mostraria a cor da página, não a da amostra.

## Contraste

O mínimo é 4,5 para 1 em texto e 3 para 1 em borda ou marca que carrega significado sozinha. A regra vale nas oito combinações.

**Código:** os pares permitidos estão em `textPairs` e `shapePairs`. As peças da V2 usam também os pares das duas tabelas abaixo. O teste lê estas tabelas. Usou um par novo? Acrescente uma linha aqui no mesmo PR.

Texto, com mínimo de 4,5 para 1:

| Texto | Fundo | Onde |
| --- | --- | --- |
| `text-sub` | `canvas`, `panel` e `dim` | Caixa de regra, cartão de chamado e contador |
| `text-sub` | `warn-surface` | Aviso do mapa de cobertura |
| `action` | `raised` | Item sob o mouse |
| `action` | `tint` | Caso selecionado no mapa |
| `text` e `text-muted` | `tint` | Caso selecionado no mapa |
| `pass-text`, `warn-text` e `run-text` | `panel` e `canvas` | Situação em linha e no título da página |
| `pass-text`, `fail-text`, `warn-text` e `run-text` | `selected` | Situação dentro da linha atual |
| `text-muted` | `selected` | Origem ou esperado dentro da linha atual |
| `canvas` | `text` | Dica do calendário e aviso flutuante |

Marca que informa sem texto, com mínimo de 3 para 1:

| Marca visual | Fundo | Onde |
| --- | --- | --- |
| `progress` | `panel` e `dim` | Ícone de andamento e barra sobre o trilho |
| `accent` | `canvas` | Contorno do bloco que recebeu foco |

Cuidados:

- **Campo:** use `control` na borda. `line-strong` é decorativo e fica abaixo de 3 para 1 nas oito combinações.
- **Barra do calendário:** `pass-fill` e `dim` podem ficar abaixo de 3 para 1. Por isso cada dia tem nome acessível e altura própria.
- **Cor misturada:** o fundo de um botão sob o mouse usa `color-mix`. O teste calcula as misturas dos botões e do cabeçalho do calendário. Uma mistura nova entra na lista `mixtures` do teste.
- **Opacidade:** não apague um texto com `opacity` para indicar menos importância. Use `text-sub` ou `text-muted`.

### Teste das oito combinações

O arquivo `tests/unit/axiom-design-v2.test.ts` confere as quatro paletas nos dois modos:

- as tabelas de paleta deste guia repetem `tokens.ts` e têm os mesmos papéis no escuro e no claro;
- os pares de `textPairs`, de `shapePairs` e das duas tabelas acima atingem o mínimo;
- o texto sobre cor misturada atinge 4,5 para 1;
- a borda de cada campo no CSS atinge 3 para 1;
- as oito combinações têm os mesmos tokens, e o CSS gerado repete cada valor;
- Configurações, a preferência salva e este guia aceitam as mesmas quatro paletas.

Quando algo falha, a mensagem lista todos os temas e valores de uma vez. Corrija a cor, ou escolha outro token na peça. Não reduza o limite nem apague a linha da tabela para o teste passar.

## Tipografia

A interface usa **Hanken Grotesk**. **JetBrains Mono** aparece só em conteúdo de máquina: commit, caminho de arquivo, código, log e resposta bruta. As duas fontes são servidas pelo painel. Não carregue fontes da internet.

A letra monoespaçada diz “isto pode ser copiado como está”. Não a use para dar aparência técnica a um texto comum.

| Papel | Tamanho | Peso | Peça |
| --- | --- | --- | --- |
| Nome da seção na barra | 1,5 rem | 720 | `.bar-title` |
| Título da página | De 1,36 a 1,9 rem, conforme a largura | 720 | `pageTitle` |
| Conclusão da investigação | 1,42 rem | 720 | `.v2-verdict` |
| Seção do painel | 1,29 rem | 720 | `sectionTitle` |
| O que acontece agora | 1,14 rem | 720 | `band` |
| Título do chamado | 1,129 rem | 720 | `.v2-ticket h3` |
| Título de bloco | 1,09 rem | 720 | `blockTitle` |
| Texto da conclusão | 1,05 rem | 450 | `.v2-finding` |
| Leitura longa | 1,045 rem | 450 | `.v2-reading` |
| Corpo | 15 px | 450 | Padrão da página |
| Nome de um item | Corpo | 670 | `sheetEntry` e `line` |
| Botão | 0,903 rem | 620 a 650 | `.v2-btn` |
| Situação | 0,89 rem | 640 | `mark` |
| Apoio | 0,86 rem | 450 | `small` e `.v2-fine` |
| Cabeçalho do calendário | 0,816 rem | 590 | `.v2-suite-head` |
| Código | 13 px | 500 | `code` |

- Um título usa `letter-spacing` de −0,019 a −0,027 em. O corpo usa zero.
- Os números têm largura fixa, por `tabular-nums`.
- Um parágrafo tem até 72 caracteres por linha.
- Não escreva palavras inteiras em maiúsculas.
- Título, nome, caminho e texto do agente quebram linha. Não os corte.
- O arquivo da JetBrains Mono tem só o peso 500. Outro peso seria simulado pelo navegador.

## Espaço, forma e ritmo

| Distância | Uso |
| --- | --- |
| 3 a 4 px | Entre nome e detalhe do mesmo item |
| 6 a 7 px | Entre ícone e palavra em situação ou botão |
| 9 a 12 px | Entre ícone e título, e entre caixas irmãs |
| 14 a 17 px | Entre título e conteúdo, e entre blocos da investigação |
| 18 a 22 px | Entre cartões e entre colunas |
| 32 a 36 px | Entre assuntos diferentes da mesma página |

| Canto | Onde |
| --- | --- |
| 15 px | Bloco, lista e estado vazio |
| 14 px | Cartão de chamado, calendário e Biblioteca |
| 10 px | Caixa interna e quadrado do tipo |
| 9 px | Botão e item do menu |
| 8 px | Item de lista lateral, regra e código |
| 6 px | Contador e marca do ambiente |
| 3 px | Barra do calendário |

Quanto mais interno o elemento, menor o canto. Não há sombra nos blocos. A profundidade vem de `canvas`, `panel` e `canvas` de novo na caixa interna. O limite é esse: um bloco com uma caixa dentro. Se precisar de um terceiro nível, use uma linha divisória.

Quando criar um espaçamento novo, prefira a escala de `tokens.ts` (4, 8, 12, 16, 20, 24, 32 e 48 px). Os valores acima vieram do desenho aprovado e já estão no CSS. Não crie variações próximas, como 13 e 15 px para o mesmo papel.

## Layout

```text
┌────────────┬──────────────────────────────────────────┐
│ Marca      │ Nome da seção  [ambiente]     leitura  ☼ │
│ Produto    ├──────────────────────────────────────────┤
│            │                                          │
│ Painel     │  Conteúdo                                │
│ Investig.  │                                          │
│ Biblioteca │                                          │
│ Reposit.   │                                          │
│            │                                          │
│ Config.    │                                          │
└────────────┴──────────────────────────────────────────┘
```

| Parte | Medida |
| --- | --- |
| Menu | 222 px, ou 202 px até 1250 px de janela |
| Barra superior | 76 px, 65 px até 1050 px e 60 px até 630 px |
| Conteúdo máximo | 1520 px |
| Lista e investigação em andamento (`.v2-wide`) | 1090 px |
| Resultado e leitura (`.v2-reader`) | 875 px |
| Duas colunas (`.v2-cols`) | 26% à esquerda, com no mínimo 228 px, e o restante |

A investigação em andamento é larga porque a pessoa acompanha várias coisas. O resultado é estreito porque a pessoa lê.

### Menu

O menu reúne Painel, Investigações, Release Notes, Biblioteca e Repositórios, nessa ordem. Configurações fica no rodapé. Pareceres e Automações não aparecem no menu. Os endereços antigos continuam abrindo.

| Página aberta | Item marcado |
| --- | --- |
| Execução, dia, automação, chamado e escolha de agentes | Painel |
| Investigação, falha de automação, fluxo e pareceres | Investigações |
| Lista de notas e solicitação por chamado | Release Notes |
| Regra e documento | Biblioteca |
| Permissões, isolamento e novo repositório | Repositórios |
| Produtos, Conexões e Simular chamado | Configurações |

O item atual tem fundo `selected`, texto em `action` e `aria-current="page"`. O contador de Investigações mostra só o que espera a pessoa. Não conte o que está em andamento.

### Barra superior

Mostra o nome da seção, a marca Demonstração, quando for o caso, e um único controle de aparência: o botão que alterna claro e escuro. No Painel, mostra também a hora da leitura e o botão Atualizar. **Diretriz:** a paleta não fica na barra. O botão “Temas” das capturas do protótipo foi substituído por essa regra.

O nome da seção só é o `h1` quando a página não tem título próprio. Em página de detalhe, o único `h1` vem de `pageTitle`.

### Responsividade

| Largura da janela | O que muda |
| --- | --- |
| Até 1250 px | Menu e espaços menores |
| Até 1150 px | Coluna lateral com 226 px e blocos com 20 px de borda interna |
| Até 1050 px | Menu vira gaveta, aberta por botão |
| Até 830 px | Chamados em uma coluna. O calendário desce para baixo do nome |
| Até 750 px | Tudo em uma coluna. Esperado e obtido ficam empilhados. Etapas em linha |
| Até 630 px | Borda lateral de 16 px. A hora da leitura sai da barra |
| Até 520 px | Os botões do fim do resultado ocupam a largura toda |
| Até 390 px | A marca do ambiente sai da barra e os jobs ficam em uma coluna |

- A página nunca rola para o lado. Um log longo rola dentro da própria caixa ou quebra linha.
- Na investigação estreita, a ordem é andamento, etapas, conteúdo e só depois a orientação.
- Quando a marca do ambiente sai da barra, a palavra Simulação precisa continuar no conteúdo.
- Botões têm cerca de 40 px de altura no celular. Itens do menu têm 44 px.
- Um dia do calendário fica mais estreito que 24 px no celular. O link do total e a escolha de dia na página de execuções são o caminho equivalente e não podem sair.

## Ícones

A coleção é a Lucide, com licença ISC guardada ao lado do código. **Código:** `lucide(nome, tamanho)`. O traço é 1,85 e a cor vem do texto. O tipo `LucideName` recusa um nome que não existe.

| Tamanho | Uso |
| --- | --- |
| 14 a 16 px | Botão, link, situação e seta |
| 17 a 19 px | Etapa, menu e título de bloco |
| 21 px | Dentro do quadrado do tipo |
| 25 px | Andamento e estado vazio |

O mesmo significado usa sempre o mesmo ícone:

| Significado | Ícone |
| --- | --- |
| Painel | `layout-dashboard` |
| Investigação e ação de investigar | `scan-search` |
| Biblioteca | `library-big` |
| Repositório e branch | `git-branch` |
| Configurações | `settings` |
| Mudar para claro e para escuro | `sun` e `moon` |
| Atualizar | `refresh-cw` |
| Voltar | `arrow-left` |
| Abrir o item da linha | `chevron-right` |
| Mais opções ou abrir trecho | `chevron-down` |
| Chamado em uma investigação, e relato | `clipboard-list` |
| Chamado no Painel e na Biblioteca | `message-square-text` |
| Pipeline e jobs | `workflow` |
| Commit | `git-commit-horizontal` |
| Período | `calendar-days` |
| Histórico | `history` |
| Passou | `circle-check` |
| Falhou | `circle-x` |
| Inconclusivo ou sem leitura | `circle-help` |
| Problema de conexão ou risco | `triangle-alert` |
| Em execução | `loader-circle` |
| Investigação na fila | `clock` |
| Cenário na fila, sem execução ou fora do escopo | `minus` |
| Falha sendo repetida | `rotate-ccw` |
| Para revisar ou pode ser afetado | `eye` |
| Revisado ou concluído | `check-check` |
| Esperam você | `user-round-check` |
| Em andamento, como grupo | `activity` |
| Etapa concluída, atual e futura | `circle-check`, `circle-dot` e `circle-dashed` |
| Pausar, retomar e pausada | `pause`, `play` e `circle-pause` |
| Cancelada | `circle-stop` |
| Plano de testes e passos da conclusão | `list-checks` |
| Impacto | `network` |
| Chamado e regras consultadas, e leitura | `book-open` |
| Regra em uma investigação e na Biblioteca | `book-marked` e `scroll-text` |
| Documento | `file-text` |
| Código e testes | `code-xml` |
| Agente e equipe | `bot` e `users` |
| Orientar e enviar | `message-square-text` e `send` |
| Defeito do produto | `bug` |
| Falha da automação | `wrench` |
| Correção sugerida | `file-code` |
| Copiar | `copy` |
| Página ou execução não encontrada | `file-question` |
| Fila vazia | `inbox` |
| Busca sem resultado | `search` |
| Ler, impedir edição, proibir | `eye`, `lock-keyhole` e `ban` |
| Testes e cenários de laboratório | `flask-conical` |
| Automação de API, front-end, jobs e performance | `braces`, `monitor`, `workflow` e `gauge` |
| Automação de acessibilidade, de confiabilidade e outra | `eye`, `shield-check` e `layers` |
| Aparência | `palette` |
| Servidor e falha de ambiente | `server` |

- O ícone ao lado de um texto é decorativo. A função já escreve `aria-hidden="true"`.
- Um controle só com ícone precisa de `aria-label` e `title`.
- Não use emoji, outra coleção nem a marca da AXIOM como sinal de “passou”.
- As telas antigas usam `icon()`, com outra coleção de nomes. Em uma tela da V2, use só `lucide()`.
- Para acrescentar um ícone, copie o desenho da mesma versão da Lucide para `lucide.ts` e confirme que a licença continua ao lado.

## Receitas

Parâmetro terminado em `Html` recebe marcação confiável, feita por outra peça. Todos os outros são escapados. Nunca passe texto de chamado, log ou agente em um parâmetro `Html` sem `esc`.

### Título da página

**Código:** `trail`, `backLink`, `crumbLink` e `pageTitle`.

- **Anatomia:** caminho de volta, link vizinho discreto, título, linha de contexto e situação ou ação à direita.
- **Hierarquia:** o título é o nome do chamado, do teste ou da execução. A linha de contexto traz origem, agente, esforço e se é simulação.
- **Use** em toda página aberta a partir de uma lista.
- **Evite** repetir no título o nome da seção, e usar mais de um `h1`.

```ts
trail(backLink(href('home'), 'Painel'), crumbLink(suiteAddress, 'API', 'layers')) +
  pageTitle({
    title: 'API, execução 8421',
    subtitle: 'Ontem, 16:42, durou 6 min 10 s',
    actionsHtml: mark('fail', 'circle-x', 'Falhou'),
  })
```

### Título de seção e de bloco

**Código:** `sectionTitle` e `blockTitle`.

- **Seção:** título maior, contador e uma ação à direita. Divide o Painel e as listas.
- **Bloco:** ícone na cor de ação, título e situação à direita. Abre um bloco.
- **Contador:** mostra a quantidade real. Se a fonte não respondeu, passe `undefined`. Não mostre zero.

### Bloco

**Código:** `surface` e, na investigação, `block`.

- **Anatomia:** fundo `panel`, borda `line`, título de bloco e conteúdo.
- **Use** para um assunto com título.
- **Evite** colocar um bloco dentro de outro. Para destacar uma regra ou resposta, use uma caixa em `canvas`.
- `block` tem `id` e recebe foco, porque a lista de etapas leva até ele.

### Botões e links

**Código:** `v2Link`, `v2Submit`, `v2Form` e `splitAction`.

| Tipo | Quando usar |
| --- | --- |
| `primary` | A próxima ação. Só um por área de decisão. No Painel, cada chamado é uma área, com o seu Investigar |
| `outline` | Ação útil que não é a principal, como Pausar ou Copiar relato |
| `soft` | Abrir um trabalho que já existe, como Acompanhar e Ver resultado |
| `link` | Navegação ou ajuste pequeno |

- Quem leva a outra página é link. Quem muda algo é formulário POST com `csrf`, `op` e `id`, por `v2Form`.
- O texto começa com verbo e diz o resultado: “Investigar falha”, “Marcar como revisado”.
- `splitAction` junta a ação e a seta de opções. A seta precisa de um nome completo, como “Escolher agentes para o chamado 4521”.
- Em listas, use `name` quando o texto visível se repete. O leitor de tela precisa saber qual item será investigado.
- Uma ação que não pode acontecer não vira um botão apagado sem explicação. Esconda-a ou diga o motivo ao lado.
- Não ofereça um botão para algo que o servidor ainda não faz.

| Estado | Aparência |
| --- | --- |
| Mouse | Fundo muda em 140 ms |
| Foco | Contorno de 3 px em `action`, com 2 px de distância |
| Pressionado | Um pouco mais escuro |
| Enviando | `disabled`, com cursor de progresso. O servidor também recusa a repetição |

### Situação

**Código:** `mark(tom, ícone, texto)` e `statusMark(statusOf(domínio, valor))`.

- **Anatomia:** ícone e palavra na cor do tom, sem fundo.
- **Use** no lado direito de título, linha e item de lista.
- `statusMark` escolhe o ícone só pelo tom. Atenção sempre vira `circle-help` e parado sempre vira `minus`. Para Em pausa, Para revisar ou Recuperando, chame `mark` com o ícone correto.
- Um valor desconhecido aparece com o texto recebido, em tom parado. Não invente uma tradução.
- **Evite** usar a situação como botão. Se ela leva a algum lugar, o link é a linha inteira.

### Lista de itens

**Código:** `sheet` e `sheetEntry`.

- **Anatomia:** ícone do tipo, nome, detalhe, situação e seta. A linha inteira é o link.
- **Use** em investigações, execuções e repositórios, quando cada item abre uma página.
- **Evite** quando a pessoa compara números entre colunas. Nesse caso, use a tabela do [design system](design-system.md#tabela).
- **Mouse:** fundo `hover`, texto em `action` e a seta anda 3 px.
- Não coloque um botão dentro da linha. Um link não pode conter outro controle.

### Cartão de chamado

**Código:** classes `.v2-ticket*`. A tela monta a marcação.

- **Anatomia:** número, área e prioridade no topo. Título e descrição no meio. Idade e ação no rodapé.
- **Prioridade:** ícone `chart-no-axes-column`, palavra e tom. Alta é `fail` e Média é `warn`. Um produto real mostra a situação do trabalho nesse lugar, porque a fonte não informa a prioridade.
- **Ação:** Investigar com a seta de opções. Se já existe trabalho, a ação passa a ser Acompanhar, inclusive em pausa, ou Ver resultado.
- **Descrição:** o cartão limita a três linhas. O texto completo fica na página do chamado, aberta pelo título.
- **Evite** começar uma segunda investigação para o mesmo chamado sem mostrar a primeira.

### Calendário de execuções

**Código:** classes `.v2-history`, `.v2-suite*`, `.v2-day` e `.v2-cell`. A tela monta a marcação.

Mostra trinta dias por automação. Responde a duas perguntas: “está quebrado agora?” e “desde quando?”.

- **Anatomia:** nome e caminho do projeto, última execução, trinta barras, total e seta. As colunas se chamam Automação, Última e Execuções.
- **Um dia tem uma barra**, com a situação da última execução daquele dia. A legenda diz: “O dia mostra o resultado da última execução”.

| Situação do dia | Classe | Altura | Cor |
| --- | --- | --- | --- |
| Passou | `pass` | 26 px | `bar-pass` |
| Falhou | `fail` | 34 px | `bar-fail` |
| Em execução | `run` | 30 px | `bar-run` |
| Sem resultado, como cancelada | `other` | 18 px | `idle-fill` |
| Nenhuma execução | nenhuma | 10 px | `dim` |
| Sem leitura | `unread` | 10 px | Contorno tracejado |

- **Sem execução não é sem leitura.** No primeiro caso, a fonte respondeu e não havia nada. No segundo, não sabemos.
- **Nome de cada dia:** data, situação e quantidade, como “quinta-feira, 25 de dezembro: falhou, 3 execuções”. A automação está no nome do grupo: “Últimos 30 dias de API”.
- **Falha escondida:** se o dia terminou bem e teve uma falha antes, a quantidade de execuções avisa que há mais para ver.
- **Clique:** um dia com uma execução abre a execução. Com várias ou nenhuma, abre a página do dia (`?view=history`), com Dia anterior, Próximo dia e a escolha de data.
- **Teclado:** cada linha é uma parada do Tab. As setas mudam o dia. Home e End vão às pontas.
- **Dica:** aparece com mouse e com foco, some com Escape e não cobre a barra.
- **Filtro “Última com falha”:** fica no endereço e marca o estado com `aria-current` e fundo `selected`.
- **Nome da automação:** em API e Front-end, abre o mapa de cobertura na camada certa. Dias, última execução, total e seta continuam levando às execuções.
- **Evite** usar o calendário para tempo, cobertura ou porcentagem.

### Mapa de cobertura

**Código:** classes `.v2-cov*`. As peças ficam em `views/coverage-parts.ts`.

- **Lugar:** seção do Painel e páginas próprias, sempre com Painel marcado no menu. Não há item novo no menu.
- **Medida:** nome, porcentagem, barra e a conta por extenso, como “11 de 14 casos com automação”. Nunca mostre só a porcentagem. Sem casos, escreva Sem base.
- **Mapa:** escolha entre Telas e API, módulos à esquerda, busca e filtro. O endereço guarda a escolha.
- **Caso:** por que testar, como testar e resultado esperado, com a foto e a regra ao lado. No celular, a foto vem primeiro.
- **Caso da API:** tabela com verificação, entrada, esperado e situação.
- **Seleção:** a caixa grava na hora. A faixa com a quantidade acompanha a página.
- **Dúvida:** fica em grupo separado e não tem caixa de seleção.
- **Decisão:** regra vigente à esquerda e nova proposta à direita. As duas ações dizem o efeito.
- **Foto:** sempre com versão, endereço e data. Sem foto, explique o motivo e ofereça a ação. Nunca use uma imagem de exemplo.
- **Evite** contar uma sugestão, um pedido ou um teste parecido como automação.

### Página da execução

**Código:** classes `.v2-branch`, `.v2-jobs`, `.v2-job` e `.v2-evidence`.

- **Anatomia:** título com situação, branch e commit, lista de jobs à esquerda e o job escolhido à direita.
- **Job que falhou:** abre primeiro. A ordem é quantidade de falhas, arquivo, nome do teste, esperado e obtido, ação de investigar, “Ver detalhe da falha” e “Ver registro do job”.
- **Relatório ausente:** a tela diz “Sem relatório de testes.” e “Isso não quer dizer que os testes passaram.” Não apresente isso como falha de um teste.
- **Outros testes com falha** ficam abaixo. O restante fica recolhido em “Todos os testes, histórico e pistas”.
- **Evite** mostrar o log inteiro aberto.

### Esperado e obtido

**Código:** `sideBySide(esperado, obtido, divergiu)`.

- **Anatomia:** duas caixas do mesmo tamanho. Só a caixa obtida fica em `fail-surface`, e só quando divergiu.
- Um valor ausente vira “Não informado”. A caixa nunca fica vazia.
- Se não houve leitura, não marque divergência. Use a situação Inconclusivo.
- Os textos vêm do registro. Não reescreva o valor para ficar mais bonito.

### Vazio, carregando e sem conexão

**Código:** `blank`.

| Estado | Ícone | Texto de exemplo | Ação |
| --- | --- | --- | --- |
| Vazio | `inbox` | Nenhum chamado aberto | Ver chamados |
| Sem resultado na busca | `search` | Nenhum resultado. Tente outra palavra. | Limpar busca |
| Carregando | Aviso em tom `run` | Lendo os jobs. | Nenhuma |
| Sem conexão | `triangle-alert` | Chamados sem leitura. O Zoho não respondeu. Isso não quer dizer que não há chamados. | Ver conexões |
| Leitura antiga | Nenhum | Leitura antiga: Hoje, 09:12 | Atualizar |
| Item não encontrado | `file-question` | Essa execução não está entre as que foram lidas. | Ver execuções |

- **Diretriz: sem conexão, o contador some.** Zero seria uma afirmação falsa.
- **Uma fonte fora do ar não derruba a página.** O bloco dela avisa e os outros continuam.
- **Carregando** aparece no bloco que está sendo lido. Não cubra a página inteira. Se já existe uma leitura anterior, mostre-a com a hora.
- **Erro** diz o que não funcionou, o que continua confiável e como resolver. Não mostra detalhe técnico, caminho nem segredo.

### Faixa de andamento

**Código:** `band`.

- **Anatomia:** ícone, posição (“Etapa 4 de 5”), frase do que acontece agora, ação e barra.
- A frase vem dos registros: “Testando CT-06 · Cancelar duas vezes”.
- A barra conta trabalho registrado. O tempo já usado pode aparecer ao lado da etapa. Não escreva porcentagem nem “faltam 2 minutos”.
- **Em pausa:** `working` falso, ícone `circle-pause` e a ação Retomar. Nada gira.
- **Na fila:** diga o que está esperando: outra investigação ou uma vaga.
- **Recuperando:** diga que a AXIOM confere o que já foi feito antes de continuar.

### Etapas

**Código:** `phases` e `stageLinks`, em `views/mission-stages.ts`.

A pessoa vê cinco etapas. O motor registra sete fases:

| Etapa na tela | Fases do motor | Bloco aberto |
| --- | --- | --- |
| Entender | `ticket` e `sources` | Chamado e regras |
| Avaliar impacto | `impact` | Impacto |
| Planejar testes | `plan` | Plano de testes |
| Executar testes | `run` | Plano de testes, com resultados |
| Concluir | `review` e `verdict` | Agentes |

- Concluída e atual são links para o bloco. Futura é só texto.
- A atual tem `aria-current="step"` e a palavra Agora ou Pausa.
- Não crie uma etapa que o motor não registra.

### Linha de teste

**Código:** `line`.

- **Anatomia:** nome do cenário, esperado, obtido e situação à direita.
- A linha atual tem fundo `selected`.
- O obtido só aparece depois da execução. Antes, a linha mostra só o esperado e “Na fila”.
- Situações do cenário: Na fila, Testando, Repetindo a falha, Aguarda você, Certo, Diferente, Inconclusivo e Não executado.
- “Diferente” diz que o valor divergiu. Ele ainda não diz de quem é o defeito.
- A mesma peça serve para áreas de impacto: “Pode ser afetado”, “Efeito indireto” ou “Fora do escopo”.

### Agente

**Código:** `agentCard`, `literal` e `disclosure`.

- **Anatomia:** nome do papel, cliente e modelo, situação da chamada, trabalho registrado e textos.
- **O texto do agente aparece como chegou.** Não corrija, não resuma e não corte. A tela só escapa a marcação e mantém as quebras de linha.
- A resposta integral fica em “Resposta integral”, recolhida, em letra monoespaçada.
- Uma resposta recusada mostra o motivo dado pelo motor. Não a troque por um texto pronto.
- Custo desconhecido é escrito como “custo desconhecido”. Nunca mostre zero no lugar.

### Orientar o agente

**Código:** classes `.v2-guide` e `.v2-sent`.

- **Anatomia:** nome do campo com ícone, área de texto, botão com contorno e lista do que já foi enviado.
- O campo fica fora das regiões que se atualizam. O rascunho nunca é apagado.
- Se o servidor recusar o envio, o texto continua no campo.
- A orientação ajuda o agente. Ela não muda permissão, plano nem resultado. Diga isso se a pessoa puder entender o contrário.

### Resultado

**Código** em `views/mission-verdict.ts`, `views/mission-failure.ts` e `views/mission-frame.ts`.

A primeira leitura deve responder o que aconteceu, até onde a prova vale e qual decisão está pendente.

1. **Contexto.** Mostre o chamado, sua origem, a versão e a tentativa. Mantenha o caminho de volta. Identifique a simulação pelo nome.
2. **Conclusão.** Use uma frase curta e destaque os valores que explicam a diferença. Distinga o relato original do que se conseguiu reproduzir. Uma falha em três cenários pode ser o mesmo defeito.
3. **Alcance.** Separe as hipóteses de impacto das verificações realizadas. Ler o código da tela não comprova que alguém testou os cliques.
4. **Casos.** Mostre primeiro os problemas. Reúna objetivo, preparação, passos, conferências e acesso às evidências por caso. Ao comparar valores, use uma linha por verificação e nomeie a venda uma vez. Preserve o registro completo quando uma separação for ambígua.
5. **Decisão.** Mostre as limitações e divergências relevantes junto ao resultado. Deixe visível a próxima ação possível.
6. **Detalhes.** Guarde histórico, identificadores internos, custos e respostas originais para consulta. Preserve o conteúdo das respostas sem executar marcação fornecida pelos agentes.

O vínculo entre um teste e um critério é uma escolha do agente. Mostre o resultado dos **casos vinculados** sem deduzir que o critério foi comprovado ou refutado. Um teste pode falhar em outra verificação. Se a leitura tiver ressalvas, preserve a dúvida junto dos valores. Um registro que perdeu integridade não sustenta a conclusão.

A gravação que acompanha o resumo precisa ser da mesma execução que forneceu os valores. Se ela estiver ausente, deixe as demais acessíveis no caso com o nome de cada rodada. Ao encerrar uma investigação, tire da fila os casos que não chegaram a terminar e omita os atalhos para seções vazias.

| Conclusão | Ícone | Tom |
| --- | --- | --- |
| Defeito do produto | `bug` | `fail` |
| Falha da automação | `wrench` | `warn` |
| Falha de ambiente | `server` | `warn` |
| Critérios atendidos | `circle-check` | `pass` |
| Inconclusivo | `circle-help` | `warn` |
| “A execução falhou” em um chamado, ou “Sem conclusão” em uma falha de automação | `triangle-alert` | `fail` |

- “Correção validada na cópia” só aparece quando a cópia foi executada e passou. Os outros títulos são “Correção não comprovada” e “Correção recusada”.
- O relato para desenvolvimento reúne provas do teste. A Release Note começa por uma escolha manual em outra página.
- Uma investigação que falhou, foi interrompida ou parou no limite não tem conclusão. Mostre o motivo e as provas que ficaram.
- Copiar um relato não envia nada. Diga “Copiado”, e não “Enviado”.

### Trecho recolhido e registros

**Código:** `disclosure` e `records`.

- Use para o registro completo de algo que a página já resume.
- O texto do link diz o que há dentro, por exemplo “Tentativas deste chamado”.
- Não esconda uma falha, uma dúvida ou uma ação pendente.
- Cada trecho tem `id`. É assim que ele continua aberto depois de uma atualização.

### Evidência de um caso

**Código:** `stage`, `film`, `moments`, `changes` e `exchange`, em `design/proof.ts`. O estilo fica em `design/styles-proof.ts`.

- **Evidências por caso.** Abra o caso para encontrar as imagens, os vídeos e os dados de cada execução. Identifique a repetição que sustenta a conclusão e mantenha o acesso às anteriores.
- **Página da prova:** usa `.v2-proof`, com até 1240 px. A ordem é esperado e obtido, avisos, vídeo ou imagem com os passos ao lado, dados, requisições, comparação e origem.
- **Palco:** mostra uma mídia por vez. As miniaturas são links e funcionam sem JavaScript.
- **Passos:** com o vídeo no palco, cada passo leva ao momento dele. Com uma imagem, a hora não aparece.
- **Ausência:** diga se o arquivo expirou, foi apagado ou mudou. Os dados continuam na página.
- **Evite** abrir a mídia em uma janela por cima da página, e tratar uma execução interrompida como resultado.

### Revisão da entrega

**Código:** `attachment` e `toggle`, em `design/proof.ts`, e a classe `.v2-send`.

- O texto, os anexos e os botões ficam em um só formulário. Baixar sempre salva antes o que está na tela.
- Os anexos ficam agrupados por caso e execução, com a contagem no título. Só a primeira execução de uma falha começa aberta. A barra de ações acompanha a rolagem no computador e fica no fim no celular.
- A página diz que nada é enviado. Uma proposta espera a decisão da pessoa.

### Quadrado do tipo

**Código:** `symbol(ícone, aparência)`.

Mostra o tipo de um projeto. No escuro, todos usam `tint` e `action`. No claro, há quatro combinações. A cor é só decoração e o tipo também aparece escrito quando importa.

### Biblioteca

**Código:** classes `.v2-find`, `.v2-library`, `.v2-module`, `.v2-doc*` e `.v2-reading`.

- **Anatomia:** busca com o botão Buscar, módulos à esquerda e grupos à direita: Documentos, Regras, Chamados e Código e testes.
- Cada item abre um resumo no lugar. “Abrir página” leva à leitura completa.
- Uma regra mostra Aprovada, Hipótese ou Divergência. Só a aprovada vale como resultado esperado.
- Só aparecem módulos com registros. O que não tem módulo fica em “Sem módulo”, no fim. Não invente documentos para preencher o espaço.

### Configurações

**Diretriz:** esta é a única página que troca a paleta.

- **Aparência:** quatro amostras com nome. Cada amostra é um botão com `aria-pressed` e mostra as cores da própria paleta no modo atual. A troca é imediata e não precisa de Salvar.
- **Claro e escuro:** o botão da barra e as opções desta página alteram a mesma preferência. Os dois precisam mostrar o mesmo estado.
- **Cenários de laboratório:** cada um tem nome, consequência e ação, conforme a tabela abaixo. Um dado simulado nunca entra em outro produto.
- **Produto e conexões:** Produtos e Conexões.
- **Registros completos:** Chamados, Automações, Execuções e Pareceres. É o caminho para as telas que saíram do menu.
- Não há ação para voltar ao estado inicial. Se for criada, ela pede confirmação e diz o que será perdido.
- **Evite** colocar uma segunda escolha de paleta em outra página. O Painel vazio do Mercado Demo pode levar à seção, com “Abrir cenários”.

| Cenário | Ação | Onde aparece |
| --- | --- | --- |
| Um chamado | Receber chamado | Mercado Demo |
| Lote de chamados | Receber lote | Mercado Demo |
| Automação com falha | Rodar testes | Mercado Demo, com o laboratório de falhas |
| Chamado simulado | Simular chamado | Produto cadastrado |
| Mercado Demo | Abrir Mercado Demo | Outros produtos, quando a demonstração está disponível |

A regra aprovada é mostrar cenários só na demonstração. As duas últimas linhas descrevem o código atual e ainda dependem de uma decisão do proprietário.

## Movimento, mouse e foco

| Situação | Movimento |
| --- | --- |
| Cor de botão, link e item | 140 ms |
| Seta da linha | 200 ms, 3 px para a direita |
| Altura da barra do dia | 170 ms |
| Preenchimento do progresso | 300 ms |
| Ícone de execução | Gira sem parar enquanto há trabalho |
| Menu em gaveta | 200 ms |

- O movimento confirma uma ação ou mostra trabalho em curso. Não há animação de entrada de página.
- Com `prefers-reduced-motion: reduce`, animações e transições param. A palavra “Em execução” continua informando.
- Todo efeito de mouse tem um equivalente com foco.
- Não remova o contorno de foco. Se ele ficar cortado, corrija o `overflow` do elemento de fora.
- Uma linha que não abre nada não reage ao mouse.

### Atualização sem interromper

`data-live="true"` em `<main>` faz a página buscar o próprio endereço a cada 650 ms. **Não crie outro temporizador.**

Na investigação, cada região usa `part(nome, html)`. O script `followParts` troca só as regiões que mudaram e:

- não troca nada enquanto a pessoa seleciona texto;
- devolve o foco ao mesmo link ou botão;
- mantém abertos os trechos que têm `id`;
- não toca no formulário de orientação, que fica fora das regiões;
- quando a situação da investigação muda durante a leitura, oferece “Atualizar página” em vez de trocar tudo.

Se a conexão cair, a página avisa que a atualização parou. O último conteúdo continua na tela.

## Texto real e texto simulado

Esta é a regra mais importante das investigações. A pessoa precisa saber, sem procurar, de onde veio cada frase.

| Origem | O que é | Como aparece |
| --- | --- | --- |
| Laboratório | Leitura feita pelo motor depois de executar | Esperado, obtido, horário e situação do cenário |
| Conclusão do motor | Resultado calculado a partir dos registros | Título do resultado |
| Agente real | Texto escrito por um modelo | Dentro do bloco Agentes, com papel, cliente e modelo |
| Agente simulado | Texto pronto do roteiro | Com a palavra Simulado ou Simulação |

- **Dado sintético e agente real podem estar juntos.** O Mercado Demo é fictício, mas o texto do Claude pode ser real. Diga as duas coisas. “Demonstração” sozinha não explica.
- **Uma simulação nunca se apresenta como IA.** Use “Simulação sem IA. As sugestões não mudam o resultado.”
- **Uma falha do agente real nunca vira simulação.** Mostre a falha.
- **O agente e o motor podem discordar.** Mostre as duas conclusões, com nomes diferentes.
- **Antes de iniciar um agente real**, avise que o texto será enviado ao provedor e que há consumo.
- **Tempo e custo** só aparecem quando foram registrados. Custo é uma estimativa informada pelo cliente.

| Escreva | Evite |
| --- | --- |
| O laboratório registrou duas solicitações | O agente confirmou o defeito |
| O Executor 1 sugere uma falha de espera | A causa é uma falha de espera |
| Três repetições passaram na cópia | Correção aplicada |
| Simulação sem IA | Análise inteligente |
| Não sabemos se há chamados na fila | 0 chamados |
| Relato copiado | Relato enviado ao Zoho |

O tom geral segue o [texto da interface](design-system.md#texto-da-interface): português simples, frase curta, fato antes da orientação.

## Investigações

### O caminho da pessoa

1. Ela vê um chamado ou uma falha no Painel.
2. Clica em Investigar, ou escolhe antes o esforço e os agentes.
3. Acompanha em uma página só e pode sair quando quiser.
4. Volta quando o contador do menu avisa.
5. Lê o resultado, decide e marca como revisado.

Cada passo precisa funcionar com um clique óbvio. Se a pessoa precisa conhecer o nome interno de uma fase, a tela falhou.

### A lista

Primeiro, separe **Chamados** e **Automações** com o seletor de origem e a contagem de cada lista. Use uma entrada por chamado. Preserve o acesso às tentativas anteriores e às decisões que ainda exigem atenção. A busca e o filtro atuam dentro da origem escolhida.

Os grupos aparecem nesta ordem. Omita grupos vazios.

| Grupo | Ícone | O que entra |
| --- | --- | --- |
| Esperam você | `user-round-check` | Resultado ou relato para revisar, envio sem confirmação, reteste disponível, pausa e dúvida sobre a regra |
| Em andamento | `activity` | Na fila, executando e recuperando |
| Concluídas | `check-check` | Resultado já revisado |
| Canceladas | `circle-stop` | Trabalho interrompido pela pessoa |

Durante a execução, a situação mostra a etapa atual. Depois, mostra a conclusão. Andamento e resultado são informações diferentes: uma investigação encerrada pode ter encontrado um defeito.

### Papel de cada bloco

| Bloco | Pergunta |
| --- | --- |
| Plano de testes | O que será conferido e o que já foi? |
| Agentes | Quem trabalhou e o que escreveu? |
| Impacto | O que mais pode ter mudado? |
| Chamado e regras | O pedido e a regra consultados são os certos? |
| Histórico | Em que ordem tudo aconteceu? |
| Resultado | O que aconteceu e o que faço agora? |

Durante a execução, a página segue essa ordem. O plano e os agentes vêm antes porque são o que está mudando.

### Falha de automação

Uma falha de pipeline entra em **Automações**, com o ícone `workflow`, e tem página própria (`?view=failure&id=...`). A conclusão deve dizer por que o teste quebrou, quando houver prova. Na apresentação, observe três cuidados.

- **Falha original** mostra a especificação que rodou, o passo em que parou e a imagem da tela, quando existir.
- **Verificações** separa o que o laboratório executou (“Certo”, “Diferente”, “Verificado”) do que o agente só sugeriu (“Só sugestão”).
- **Causa apontada pelo agente** leva o nome dele: “Falha da automação, segundo o Claude”. Se os registros disserem outra coisa, a página mostra a conclusão dos registros e avisa a diferença.

### Release Notes

A entrada no menu abre a lista de chamados. **Criar Release Note** abre a página do chamado selecionado sem registrar um pedido. Só o envio do formulário guarda a solicitação. As três escolhas são mutuamente exclusivas e começam sem seleção em um pedido novo. Use **BUG**, **Melhoria** e **Atendimento legal**. Cada modelo fica marcado como **Em breve**.

Mostre a origem e o pedido do chamado. Preserve a distinção entre solicitar, alterar o tipo, retirar a solicitação e publicar. Não use selo de publicação, texto fictício, anexo de teste ou aprovação automática. O formulário deve funcionar por teclado e permanecer legível em uma coluna.

### Permissões

A lista de Repositórios marca cada um como “Somente leitura” e mostra a trava lida, como “Commit bloqueado”, “Push permitido”, “Trava sem leitura” ou “Sem pasta local”. A página de um repositório traz “Regras para os agentes”, com commit e push proibidos, e “Trava no Git deste clone”. Permitido, proibido e bloqueado seguem as palavras do [design system](design-system.md#etiqueta-de-situação). A tela não apresenta uma regra como se fosse uma trava técnica comprovada.

## Acessibilidade

- Tudo funciona só com o teclado, na ordem em que aparece.
- O link “Ir para o conteúdo” é o primeiro foco da página.
- Há um `h1` por página, e os títulos não pulam nível.
- Lista é lista, link é link e botão é botão. Não use `div` com clique.
- Cor, altura e posição nunca são a única informação.
- O progresso usa `<progress>` com nome acessível.
- Uma mudança importante usa `role="status"`. Não anuncie cada atualização de 650 ms.
- Com zoom de 200%, nada se sobrepõe nem some.
- A gaveta do menu fecha com Escape e devolve o foco ao botão.

## Segurança da tela

- O servidor confere produto, permissão, `csrf`, tamanho e valor de cada campo. O HTML nunca é a única validação.
- Todo texto externo passa por `esc` ou por uma peça que escapa.
- Só existem scripts com o nonce da página. Não use `onclick`, estilo ou script de outro endereço.
- Caminho local, token e detalhe técnico de erro não aparecem.
- Preferência visual não vai ao servidor nem ao endereço.

## Diferenças conscientes em relação ao protótipo

| No protótipo | Na plataforma | Motivo |
| --- | --- | --- |
| Botão Temas e menu de cores na barra | Só claro e escuro na barra. Paleta em Configurações | Decisão do proprietário |
| Cenários no Painel e no menu | Em Configurações, só na demonstração | Produto real não simula dados |
| Tempo simulado e botão 4× | Trabalho registrado, sem estimativa | Progresso precisa ser verdadeiro |
| Painel lateral para detalhes | Páginas com endereço próprio | Funciona sem JavaScript, com voltar e com link |
| Dados guardados no navegador | Dados do servidor | Uma só fonte de verdade |
| Textos prontos do agente | Conclusão baseada nos registros e originais em detalhes | Entender o resultado e auditar cada contribuição |
| Título da barra como `h1` | `h1` só na página | Um título principal por tela |

Outra diferença só entra aqui depois de aprovada. Uma diferença por engano é defeito.

## Como estender

1. **Procure uma receita.** Mude o texto antes de mudar a peça.
2. **Falta um caso?** Acrescente um parâmetro à peça existente e documente quando usar.
3. **Peça nova** só quando duas telas precisarem dela, ou quando a informação não couber em nenhuma. Ela nasce em `design/`, escapa os textos e tem estados de vazio e erro.
4. **Classe nova** começa com `v2-` e usa só variáveis.
5. **Cor nova** exige um significado novo, valor nas oito combinações e par de contraste.
6. **Paleta nova** entra em `paletteChanges`, na lista de valores aceitos, em Configurações e nas tabelas deste guia.
7. **Situação nova** entra em `status.ts` com palavra e tom.
8. **Contrato ou princípio alterado** exige um ADR.

### Exemplo completo

Uma página nova que mostra os testes instáveis de uma automação:

```ts
export function unstable({ space }: Props) {
  const top =
    trail(backLink(href('home'), 'Painel')) +
    pageTitle({ title: 'Testes instáveis', subtitle: 'Últimos 30 dias' })
  const reading = readUnstable(space)
  if (reading.state === 'unread')
    return page(
      top +
        blank({
          icon: 'triangle-alert',
          title: 'Não foi possível ler as execuções.',
          text: 'Não sabemos se há testes instáveis.',
        }),
    )
  if (!reading.tests.length)
    return page(top + blank({ icon: 'circle-check', title: 'Nenhum teste alternou o resultado.' }))
  const rows = reading.tests.map((item) =>
    sheetEntry({
      href: item.address,
      title: item.name,
      detail: `${item.changes} mudanças de resultado em ${item.runs} execuções`,
      icon: 'workflow',
      asideHtml: mark('warn', 'triangle-alert', 'Instável'),
    }),
  )
  return page(top + sheet(rows))
}
const page = (html: string) => `<div class="v2-wide">${html}</div>`
```

`readUnstable` é fictícia. O exemplo mostra o que importa: separar sem leitura de vazio, usar as peças prontas e não escrever cor nem HTML com texto externo.

## Roteiro de conferência

### Automática

Rode os dois testes de design ao mudar token, peça ou texto de situação:

```bash
node --import tsx --test tests/unit/axiom-design.test.ts tests/unit/axiom-design-v2.test.ts
```

O primeiro compara a tabela do [design system](design-system.md) com os tokens, procura cor fora de `tokens.ts` e confere se as peças escapam texto externo. Inclua ali cada peça nova que recebe texto. O segundo confere as tabelas deste guia e o [contraste das oito combinações](#teste-das-oito-combinações).

Antes do push, teste as telas afetadas e rode `npm run antes-de-enviar`.

### Paridade com a referência

1. Suba a demonstração e abra a mesma tela da captura.
2. Use a mesma largura: 1370 px ou 390 px.
3. Escolha a mesma paleta e o mesmo modo.
4. Compare nesta ordem: posição dos blocos, hierarquia dos títulos, espaços, cores, ícones e textos fixos.
5. Ignore dados e textos de agentes. Eles devem ser diferentes.
6. Passe o mouse e o foco por um botão, uma linha, um dia e um item do menu.
7. Registre cada diferença como defeito ou como mudança aprovada.

### Paridade com o código

1. Todo token citado aqui existe em `ColorToken`.
2. Toda peça citada é exportada por `v2.ts`, `v2-detail.ts` ou `lucide.ts`.
3. Toda classe citada existe em um arquivo `styles-v2*.ts` ou `v2-detail-styles.ts`.
4. As tabelas de paleta repetem `tokens.ts`.
5. Uma peça sem uso em nenhuma tela é removida ou ganha uma justificativa.

### Matriz mínima

| O que | Combinações |
| --- | --- |
| Painel, investigação em andamento e resultado | Quatro paletas, claro e escuro, em 1440 px |
| Todas as telas alteradas | Azul claro e escuro, em 1440 px e 390 px |
| Barra de progresso | Âmbar escuro e claro |
| Estados | Vazio, carregando, sem conexão, erro e texto longo |
| Investigação | Na fila, executando, em pausa, recuperando, com falha do agente, cancelada e concluída |
| Modo de agente | Simulado e real |
| Entrada | Mouse, só teclado e movimento reduzido |

Uma captura do modo simulado não comprova o modo real. Registre qual foi usado.

## Critérios de aceite

- [ ] A página responde a uma pergunta e tem no máximo uma ação principal por área de decisão.
- [ ] O que espera a pessoa aparece primeiro.
- [ ] Vazio, sem leitura, sem execução e inconclusivo são distinguíveis sem cor.
- [ ] Simulação e agente real estão escritos na página.
- [ ] O texto do agente está igual ao recebido.
- [ ] O laboratório, o motor e o agente não têm as falas misturadas.
- [ ] As oito combinações de tema foram vistas nas telas principais.
- [ ] O contraste foi conferido para cada par novo.
- [ ] A paleta só pode ser trocada em Configurações.
- [ ] Os cenários de demonstração não aparecem em um produto real.
- [ ] A página funciona em 390 px, sem rolagem lateral.
- [ ] Tudo funciona só com o teclado, com foco visível.
- [ ] Uma atualização preserva rascunho, foco, seleção e trechos abertos.
- [ ] Com movimento reduzido, nada gira e tudo continua claro.
- [ ] Os endereços antigos continuam abrindo.
- [ ] Nenhuma cor foi escrita fora de `tokens.ts`.
- [ ] Este guia foi atualizado, se uma regra ou peça mudou.
