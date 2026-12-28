# AXIOM · Central local de QA

O painel reúne chamados do Zoho Sprints, pipelines do GitHub Actions e do GitLab.com e verificações de um laboratório HTTP local. Uma instância atende uma pessoa e um ou mais produtos, sempre separados. AXIOM é também o nome do projeto inteiro, antes chamado QA Intelligence. Este guia trata só do painel. O pacote npm se chama `axiom-qa` ([decisão](arquitetura/decisoes/2026-12-25-pacote-e-pasta.md)).

## Aparência e telas

O menu tem Painel, Investigações, Biblioteca e Repositórios. Configurações fica no rodapé.

- **Painel:** os chamados para investigar e os últimos 30 dias de cada automação. Clique em um dia para ver a execução, os jobs e o que o teste esperava e obteve. Nos produtos cadastrados, o [mapa de cobertura](axiom-mapa-cobertura.md) mostra o que já tem teste e o que falta.
- **Investigações:** no Mercado Demo, as investigações com agentes. Nos outros produtos, o que precisa de decisão e todos os pareceres.
- **Biblioteca:** documentos, regras, chamados e código, por módulo.
- **Repositórios:** o que está vinculado ao produto e o que os agentes podem fazer em cada um.
- **Configurações:** quatro paletas, modo claro ou escuro, produtos, conexões e registros completos. Os cenários de laboratório aparecem só nas demonstrações.

A paleta e o modo ficam guardados no navegador. O modo também muda pelo botão no alto da página. As cores, os textos e as peças seguem o [design system](design-system.md) e o [guia visual da V2](design-system-v2.md), que devem ser lidos antes de criar ou mudar uma tela.

O tipo de cada automação, como API ou Front-end, é deduzido do nome do repositório. Um nome não reconhecido aparece como está. Isso só muda o rótulo e o ícone, nunca o resultado. Um projeto sem leitura aparece como Sem leitura e não conta como aprovado.

## Experimentar sem credenciais

Em um checkout com Node 24, execute `npm ci` para instalar e compilar. Inicie com `npm run axiom`. Abra o endereço de loopback impresso. Encerre o processo com Ctrl+C. Em caso de alteração dos fontes, execute `npm run build` antes de reiniciar.

1. Sem AXIOM_PROFILE e sem produto cadastrado, o painel abre a Clínica Demo. Depois do primeiro cadastro, ela continua no seletor de produto. As atividades e os pipelines são fictícios. O laboratório é um servidor local separado, com cálculos que erram de propósito. O endereço do laboratório muda ao reiniciar.
2. No Painel, clique no título do chamado 1842. Confira as condições de aceitação, o alvo e as verificações. Clique em Executar fluxo completo de QA. A aplicação consulta o laboratório duas vezes por cenário. O teto incorreto produz 140 no lugar de 150. Uma segunda aplicação do percentual produz 128 no lugar de 160.
3. Saia da página e retorne por Configurações, em Pareceres. Selecione uma etapa anterior para ler sem seguir o progresso automático. Ver etapa atual volta ao acompanhamento. Pausar atua entre etapas. Cancelar interrompe a tentativa. Só uma execução por produto pode estar ativa.
4. Confira os passos e a revisão de consistência. Salve um rascunho e exporte o registro em Markdown. A AXIOM não publica comentários nem altera chamados. O rascunho é local e não muda o parecer.
5. O item 1843 verifica o controle saudável. O 1844 não tem versão, por isso o resultado é inconclusivo e nenhum teste é disparado.

## Cadastrar um produto e seus repositórios

1. Em Configurações, abra Produtos e escolha Cadastrar produto. Informe o nome e, se houver, o endereço do laboratório, como `http://127.0.0.1:9966`. Cada produto ganha um endereço próprio no painel e não divide nada com os outros.
2. Em Repositórios, escolha Vincular repositório e informe `dono/nome`. Diga se é código do produto ou testes. A pasta local é opcional. Ela permite usar a trava e rodar os testes no seu computador.
3. Para ler o GitHub, a AXIOM usa o GitHub CLI já conectado neste computador. Se faltar, rode `gh auth login` no terminal. A AXIOM só faz leituras e não vê o token.

Para ver cada teste na tela, o pipeline precisa publicar o relatório JUnit em um artefato com `junit` no nome. No Playwright, use o reporter `junit` e a ação `upload-artifact`. Sem o relatório, a tela mostra os jobs e avisa que os testes não foram lidos. Com um pipeline rodando, a página se atualiza sozinha.

## Conectar o Zoho Sprints a um produto

Em um produto cadastrado, abra **Configurações → Integrações → Zoho Sprints**. Este fluxo atende contas em zoho.com no Windows. Você pode cadastrar um produto sem adicionar repositórios.

1. No [console do Zoho](https://api-console.zoho.com/), abra o Self Client. Copie o Client ID e o Client Secret da aba Client Secret para os campos protegidos do painel. Não envie esses dados ao chat.
2. Em Generate Code, `ZohoSprints.teams.READ` permite testar as equipes. Para ler a fila, inclua também `ZohoSprints.projects.READ`, `ZohoSprints.projectsettings.READ`, `ZohoSprints.sprints.READ` e `ZohoSprints.items.READ`. Se a conexão existente já tem essas permissões, comece pela prévia. Gere um código de uso único para a conta desejada. Os minutos escolhidos valem só para usar esse código.
3. Cole o código na AXIOM e clique em **Conectar ao Zoho**. Não passe pelo Postman antes. O painel troca o código e verifica o acesso às equipes. Só confirma a conexão após salvar os dados de renovação protegidos pelo Windows.
4. **Testar conexão** pede um novo acesso e confirma a leitura das equipes. **Sincronizar** reutiliza o acesso atual enquanto for válido. O painel também verifica a conexão na abertura. A renovação ocorre quando o serviço precisa consultar o Zoho. Não há consultas periódicas.
5. Em **Desconectar deste produto**, confirme **Desconectar** para apagar o vínculo local. Para retirar a autorização no próprio Zoho, use sua conta no provedor. Se o código expirou ou já foi usado, gere outro. Se o vínculo foi revogado, use **Conectar novamente**.

O perfil por arquivo descrito abaixo continua independente. A proteção das credenciais depende do usuário atual do Windows. Não compartilhe a pasta do painel com outros programas ou pessoas.

### Escolher a Fila de QA

1. Na mesma página, clique em **Configurar a fila**. Escolha a equipe se houver mais de uma e selecione o projeto. Digite o número de um chamado que esteja no quadro Kanban. Esse exemplo localiza o quadro, sem limitar a fila ao chamado informado.
2. Confira as duas colunas. A AXIOM procura **Backlog homologação** e **Em Homologação** pelo nome. Confira também o nome do espaço na URL do Zoho. Se faltar esse dado, o painel não oferece o link direto nem a sessão web.
3. Clique em **Ver prévia** e confira os títulos e totais antes de **Salvar Fila de QA**. O cadastro é local e separado por produto. A consulta inclui quem ainda está sem responsável. Para rever a seleção, clique no nome do quadro no Painel.
4. No Painel, quatro cartões aparecem primeiro. Use **Mostrar mais** para ver os demais. O código abre a página original. O título abre os detalhes na AXIOM. Uma falha de leitura mantém a indicação do último acesso e pode deixar a lista desatualizada. **Atualizar chamado** relê os detalhes.

Um subitem pode ter saído da coluna do chamado principal. A AXIOM confere se ele ainda pertence ao chamado antes de incluí-lo. A marca `[NC]` identifica uma não conformidade em um subitem. `[QUALITY]` indica uma descoberta independente de QA. O tipo do item vem de outro campo. Comentários e vínculos recuperados pelo histórico podem estar incompletos. Um nome antigo de liberação não confirma a versão de teste.

### Imagens, versão e contexto

Em um chamado com imagens compatíveis ou liberação associada, abra **Sessão do Zoho** e escolha **Entrar no Zoho e carregar** na primeira vez. É necessário o Chromium do Playwright instalado no mesmo computador. Entre no Zoho na janela separada com a conta desse projeto. Aguarde o chamado aparecer. A janela fecha sozinha. A sessão web fica protegida pelo Windows neste produto. Enquanto for válida, **Carregar imagens** ou **Conferir versão** reutiliza a sessão em segundo plano. Ela pode expirar antes da conexão da API. Use **Esquecer sessão web** para remover a cópia local ou encerre a sessão na conta Zoho para invalidá-la no provedor.

O leitor procura imagens PNG e JPEG nos anexos e na descrição do chamado principal. Confira no Zoho os demais formatos, imagens dos comentários e arquivos dos subitens. Uma leitura aceita até 20 imagens, 10 MiB por arquivo e 40 MiB no total. A galeria mantém em memória as imagens de um chamado por produto. Clique na miniatura para ampliar. O nome da liberação vem dos links visíveis nos detalhes do chamado. Quando a página não permite confirmar esse dado, o histórico continua identificado como tal.

**Investigar** abre a preparação do contexto. **Baixar contexto** gera um arquivo JSON local com os textos lidos, referências de imagens e lacunas, sem os arquivos de imagem, credenciais ou links de download temporários. Esse arquivo pode conter dados privados. A consulta de um quadro não dispara testes, não envia dados a um modelo e não escreve no Zoho. Para testar, [autorize e confirme uma verificação](#verificar-um-chamado-da-fila-no-laboratório). **Criar Release Note** parte apenas do chamado original e sugere o modelo quando o tipo permite. A escolha é manual.

### Verificar um chamado da fila no laboratório

A tela do chamado pode rodar verificações repetíveis no laboratório local do produto. São leituras GET de um campo da resposta. O texto do Zoho não escolhe o endereço, o teste nem o valor esperado.

1. Cadastre o produto com o endereço do laboratório e use só dados sintéticos.
2. Abra o chamado. Em **Investigar**, copie o **Modelo da autorização** para `verifications.json` na pasta da AXIOM, a mesma do `products.json`. Se o arquivo já existe, acrescente apenas o chamado. A tela não cria nem altera esse arquivo.
3. Preencha os textos vazios, como no exemplo fictício abaixo.
4. Atualize a página. Confira o plano e o que fica sem resposta, marque a confirmação e execute.
5. Leia o parecer, revise o rascunho e exporte o registro. Compartilhar é uma ação sua, fora do painel.

```json
{
  "schema": 1,
  "products": [
    {
      "id": "loja",
      "project": "8001",
      "base": "http://127.0.0.1:9966",
      "tickets": [
        {
          "item": "3010",
          "number": 301,
          "version": { "path": "/version", "field": "version", "expected": "api-15" },
          "criteria": ["O total respeita o teto"],
          "uncovered": ["Arredondamento na tela"],
          "checks": [
            { "name": "Total com teto", "path": "/total", "field": "total", "expected": "150" }
          ]
        }
      ]
    }
  ]
}
```

- `version` é obrigatório. O laboratório precisa informar a própria versão em um campo de primeiro nível. Ela é lida antes e depois. Se for outra, o resultado é Inconclusivo, nunca Reprovado.
- `criteria` diz o que as verificações respondem. `uncovered`, opcional, diz o que você sabe que falta.
- Cada chamado aceita até 12 verificações, com as [mesmas regras do perfil por arquivo](#perfil-de-um-produto-por-arquivo). Um erro em qualquer parte recusa o arquivo inteiro.

Na confirmação, o servidor consulta o Zoho de novo e compara chamado, projeto, laboratório, versão, verificações, lacunas e não conformidades com o plano que você viu. Uma mudança ou uma leitura que falhou impede a execução. Entre duas consultas passam ao menos 10 segundos. Se você confirmar antes disso, nada roda e a tela pede para aguardar.

Antes da primeira leitura do laboratório, a AXIOM confere outra vez o plano e a idade da leitura do Zoho. Se ela tiver mais de 2 minutos, por exemplo depois de uma pausa, nada roda e é preciso confirmar de novo. A consulta ao Zoho é só de leitura e o resultado fica neste computador. Reler o chamado descarta as imagens e a liberação carregadas, como em **Atualizar chamado**.

**Sem divergência** quer dizer que as verificações autorizadas passaram. Isso não aprova o chamado. O registro traz as lacunas, entre elas as não conformidades que parecem abertas. Ele guarda o código e o título do chamado, sem a descrição e os comentários, e continua no histórico depois de desconectar o Zoho. O motivo do desenho está na [decisão](arquitetura/decisoes/2026-12-28-verificacao-chamado-fila.md).

### Investigar um chamado da fila com IA

Nesta opção o Claude escolhe quais verificações autorizadas ler e explica o resultado. A AXIOM faz as leituras no laboratório. A verificação local acima continua igual e não usa IA.

1. Confira se o laboratório tem só dados sintéticos. No chamado, em `verifications.json`, acrescente `assistant` ao lado de `checks`:

   ```json
   {
     "assistant": {
       "request": "Conferir se a cobrança respeita o teto combinado",
       "limit": 1,
       "synthetic": true
     }
   }
   ```

2. Inicie o painel com `AXIOM_AGENTS=1` e o Claude Code autenticado. Sem essa variável ou sem `assistant`, nada é enviado.
3. Em **Investigar com IA**, confira a lista do que será enviado, marque a autorização e execute. Essa confirmação não serve para a verificação local, nem o contrário.

- `request` é o pedido com as suas palavras. `limit` vai de 1 ao número de verificações. `synthetic` precisa ser `true` e é a sua declaração sobre os dados.
- Vão à Anthropic o pedido, os critérios, o nome e o valor esperado de todas as verificações, e os valores lidos das escolhidas. Textos e código do Zoho, imagens, endereço, caminhos, campos técnicos e versão ficam no computador.
- A tela recusa textos de envio com endereço, caminho, e-mail ou trecho copiado do chamado. Esse filtro não reconhece todo dado de cliente. Revise antes de autorizar.

A autorização é conferida de novo antes de cada envio e de cada leitura. Se a leitura do Zoho passar de 2 minutos durante a análise, a AXIOM consulta o Zoho outra vez. A versão do laboratório é lida no começo e no fim.

O parecer só conclui quando a IA e as leituras concordam. Caso contrário, fica Inconclusivo e a divergência lida continua visível. O registro mostra o que não foi verificado, as consultas e o custo estimado, quando informado. Nada é publicado nem aprova o chamado. O motivo do desenho está na [decisão](arquitetura/decisoes/2026-12-28-investigacao-ia-fila.md).

## Regras dos agentes em cada repositório

A lista de Repositórios mostra duas coisas diferentes:

- **Proibido** é uma regra da AXIOM para os agentes. O original é somente leitura. Só a análise de performance pode editar uma cópia temporária, e só a automação escreve na área de QA separada. Commit e push são proibidos nos dois ambientes. A regra orienta os agentes. Ela não impede tecnicamente outro programa.
- **Bloqueado** é a trava do Git, lida de verdade no clone local. Ela só existe se você a ligar.

A tela Isolamento lista o que precisa estar comprovado antes de editar a cópia de performance: original protegido, cópia sem Git nem credenciais, ações restritas e rede limitada ao laboratório. O painel não faz essa verificação e não executa a análise. Por isso todas as condições aparecem como não comprovadas e a edição fica negada. As regras completas estão nos [limites do módulo de performance](performance/escopo.md).

## Permitir ou travar commit e push

Abra o repositório em Repositórios e escolha o que é permitido. A trava fica na configuração do Git daquela pasta e recusa commit e push, inclusive com `--no-verify`. Baixar atualizações, trocar de branch e guardar mudanças continuam funcionando. Um pull que precise criar um commit, por ter mudanças dos dois lados, é recusado. Se isso parar um rebase no meio, use `git rebase --abort`. Ela vale para você e para qualquer IA. Para trabalhar na pasta, libere na mesma tela e trave de novo depois.

A trava evita um envio sem permissão. Ela não segura quem altera a configuração do Git de propósito, usa outro clone ou envia pelo site do GitHub. A edição de arquivos por outros programas também fica fora do controle da AXIOM. Retirar o repositório do cadastro não retira a trava.

## Consultar o Knowledge Core

A Biblioteca mostra as regras do produto e as fontes de cada uma, por módulo. O link Ver todas as regras em lista abre a relação completa, com situação e data. Ela só lê. Para registrar ou revisar uma regra, use os comandos do [conhecimento por produto](engenharia/conhecimento-produtos.md).

Uma regra aparece como Aprovada quando tem uma revisão confirmada, atual e sem contestação. Sem isso ela é Hipótese. Se foi contestada ou há valores em conflito, é Divergência. A tela conserva a aprovação anterior como histórico e mostra que o uso pelos agentes fica suspenso até revisão. Uma observação da mesma chave aparece mesmo quando foi registrada de forma independente. O comportamento observado nunca vira o resultado esperado. A Clínica Demo traz regras de exemplo, marcadas como sintéticas. Os outros produtos só mostram o que estiver na própria base.

Para ligar a base de um produto cadastrado, crie `knowledge.json` na pasta da AXIOM, a mesma do `products.json`:

```json
{
  "schema": 1,
  "products": [
    {
      "id": "loja",
      "home": "C:/qa-privado/loja",
      "organization": "acme",
      "product": "loja"
    }
  ]
}
```

- `id` é o nome do produto no endereço do painel, como em `/p/loja/`.
- `home` é o caminho completo da pasta privada de QA, que contém o `scope.json` e a base. Ela não pode ser um atalho nem ficar dentro de um repositório cadastrado.
- `organization` e `product` precisam ser iguais aos do `scope.json`. Dois produtos não dividem a mesma base.

O painel lê apenas a versão, a data e as fontes liberadas no `scope.json`. Esse vínculo não pode ser criado nem mudado pela tela. Se algo não conferir, a tela diz que não leu a base e não mostra nenhuma regra. O motivo da escolha está na [decisão](arquitetura/decisoes/2026-12-25-painel-conhecimento.md).

## Simular a chegada de um chamado

Em Chamados, escolha Simular chamado. Você pode escrever o seu ou usar um cenário pronto. Os cenários vêm do arquivo `axiom.json` na raiz do repositório de testes local:

```json
{
  "chamados": [
    {
      "nome": "Nome do cenário",
      "resumo": "O que ele ensaia",
      "titulo": "Título do chamado",
      "descricao": "Texto do chamado",
      "criterios": ["Um critério por item"],
      "versao": "api 1.2",
      "testes": ["VIS-02"]
    }
  ]
}
```

Cada código em `testes` corresponde ao teste que tem `[VIS-02]` no título. O fluxo analisa o chamado e para no plano. Depois da sua aprovação, roda os testes escolhidos duas vezes na pasta local, contra o endereço do laboratório. Os testes precisam estar instalados com `npm ci` e usar Playwright. Antes de rodar, a AXIOM pede a lista ao Playwright, sem executar nada. Se a seleção alcançar um teste fora do plano, ou se o `baseURL` for outro, nada roda e o resultado fica inconclusivo. O endereço do laboratório também vai na variável `BASE_URL`. A conferência cobre o `baseURL` da configuração. Um endereço escrito dentro do próprio teste, em `test.use` ou no `globalSetup` não é visto, então confira isso ao cadastrar a pasta. A AXIOM desliga as novas tentativas automáticas. Um teste que as liga no próprio arquivo não roda, para não esconder falha intermitente. Uma suíte com projeto de preparação em `dependencies`, comum para login, também não roda por enquanto, porque a preparação fica fora do plano. Rodar executa o código daquele repositório, por isso cadastre só pastas em que você confia.

Um valor diferente do esperado nas duas rodadas reprova. Queda de conexão, produto parado ou resultado diferente entre as rodadas fica inconclusivo. O chamado aparece como simulado em todas as telas e no relatório. Nada é enviado ao Zoho.

## Simular uma investigação completa

A central de Investigações separa chamados e falhas de automação. No Mercado Demo, o Zoho, o Git e o produto são simulados neste computador. Nada é enviado para fora no modo padrão.

1. Inicie o painel sem AXIOM_PROFILE. Escolha Mercado Demo no seletor de produto e abra Configurações para receber os chamados simulados.
2. Receba o chamado #4521. Na página dele, o esforço Leve já vem marcado. Escolha Investigar. Você pode sair da página ou fechar a aba.
3. Acompanhe por Execução, Impacto, Plano de testes, Evidências e Atividade técnica. O plano começa com cinco cenários e ganha o sexto quando a leitura do Git mostra uma nova tentativa de estorno.
4. Responda à dúvida do prazo, se quiser. Sem resposta, só o cenário do prazo fica inconclusivo.
5. No parecer, confira os dois pedidos de estorno para o mesmo pagamento e o único crédito. Revise o relato, ajuste o texto e aprove. O destino é fictício.
6. Disponibilize a versão 4.18.3 no laboratório e reteste. Confira o que mudou no histórico do mesmo chamado. A correção pode ser revisada sem pedir uma Release Note.

Para repetir, receba o chamado outra vez. O laboratório volta para a 4.18.2 e o histórico anterior continua disponível. O lote de dez mostra a fila: duas investigações por vez e uma escrita por base de dados. Ele inclui casos aprovados, um reprovado que a 4.18.3 não corrige, um inconclusivo por falta de regra e um com resposta perdida, que o motor confere sem repetir a ação.

| Esforço | Equipe |
| --- | --- |
| Leve | 1 executor |
| Moderado | 1 executor e 1 revisor |
| Pesado | 1 coordenador, 2 executores e 1 revisor |
| Máximo (histórico) | 1 coordenador, 3 executores e 1 revisor |

O esforço define a equipe. A AXIOM não interrompe uma investigação nem uma resposta da IA por tempo ou custo. As permissões continuam as mesmas. Uma investigação Leve pode receber uma revisão sem perder as provas. Os executores dividem os cenários e rodam um por vez na mesma base.

**Pausar, cancelar e retomar.** A pausa e o cancelamento valem no fim da etapa atual. Se o painel fechar, a investigação continua na próxima abertura. Antes de repetir uma ação, o motor confere no laboratório se ela já aconteceu. O tempo ativo exclui pausas e espera na fila.

**Quando o ambiente muda.** Instalar outra versão no laboratório encerra sem conclusão as investigações ativas naquela base. As provas anteriores continuam disponíveis, mas não valem para a versão nova.

**Claude ou Codex.** O padrão é o agente simulado, sem IA, sem custo e com resultado repetível. Com AXIOM_AGENTS=1, Personalizar agentes permite escolher um cliente por função. Ele recebe o chamado sintético, as regras e a sua orientação, e isso vai ao fornecedor. Não escreva dados reais na orientação. O cliente só sugere: os testes, as provas e o parecer vêm do motor. Se ele falhar, a tela mostra a falha. O custo não é informado pelo cliente e aparece como indisponível. No Claude, o painel pede o Opus 5.6 para a coordenação e o Sonnet 5.6 para as outras funções. O Codex usa o modelo padrão do cliente.

Os dados ficam em `mercado-demo`, dentro da pasta da AXIOM. Só um painel por vez usa essa pasta. Um segundo painel abre sem o Mercado Demo e mostra o motivo no terminal. Para recomeçar do zero, feche o painel e apague só essa pasta. O motivo do desenho está na [decisão](arquitetura/decisoes/2026-12-25-central-investigacoes.md).

## Investigar com agentes reais

Neste modo o Claude analisa o chamado, aponta o impacto e escreve os casos de teste. O motor executa cada caso no laboratório do Mercado Demo e devolve ao agente o que foi registrado. Nada vai ao Zoho e nenhum produto cadastrado participa.

Instale o Claude Code nativo, entre na sua conta e inicie o painel com as duas autorizações:

```powershell
$env:AXIOM_AGENTS = '1'
$env:AXIOM_REAL_MISSIONS = '1'
npm run axiom
```

Cada investigação envia ao provedor o chamado sintético, as regras, as orientações e as observações do laboratório. Isso consome cota ou gera custo. Não escreva dados reais na orientação. Quando o cliente informa o custo, o painel mostra a estimativa. O provedor pode cobrar pelo uso e aplicar suas próprias cotas.

| Etapa | Quem responde | O que é executado |
| --- | --- | --- |
| Impacto | Coordenador, ou o executor quando não há coordenação | Nada, é análise |
| Plano | Cada executor, ao mesmo tempo | Nada, são os casos propostos |
| Execução | Cada executor lê as observações dos próprios casos | Todos os casos. Uma falha é repetida com dados novos |
| Revisão | Revisor, que primeiro escreve casos sem ver os resultados | Os casos do revisor e a repetição dos escolhidos |

O valor observado sempre vem dos registros do laboratório. Um agente pode deixar um resultado sem conclusão, mas não aprova nem reprova. Regra com fontes divergentes não sustenta resultado esperado, então neste modo não há pergunta sobre o prazo.

A resposta de cada agente fica guardada por inteiro, mesmo quando o motor a recusa. Uma resposta recusada pode ser corrigida uma vez. Se o agente falhar, a investigação termina sem conclusão e mantém as provas. A simulação nunca entra no lugar dele. O motivo do desenho está na [decisão](arquitetura/decisoes/2026-12-25-investigacoes-reais.md).

## Conferir as evidências de um chamado

No Mercado Demo, defina `$env:AXIOM_PROOFS = '1'` antes de iniciar o painel. É possível usar o roteiro de demonstração ou as duas autorizações para agentes reais acima. Use uma pasta própria em `AXIOM_HOME` e somente dados fictícios. O navegador Chromium precisa estar instalado para as imagens e o vídeo. Confira em **Configurações** o que será guardado, por quanto tempo e o espaço disponível.

1. Abra um chamado e clique em **Investigar**. Na análise de impacto, confira o que motivou a investigação. Para consultar também diferenças de código e documentação, forneça o caminho absoluto de um perfil autorizado em `AXIOM_IMPACT_PROFILE`. O exemplo compara dois commits locais de um repositório sintético. Essa análise sugere riscos e aponta as fontes que faltaram.
2. Em **Evidências**, abra um caso. Compare esperado e obtido e siga os passos até a resposta da API e o estado da venda. Confira a rodada selecionada. Uma reprodução usa novos dados. Para documentar o primeiro evento, escolha a execução original. O vídeo mostra a página do laboratório e indica quais ações foram executadas ou recuperadas.
3. Leia os limites junto com a conclusão. Por exemplo, dois pedidos de estorno e uma única baixa no saldo da venda não demonstram dois créditos no cartão do cliente.
4. Em **Revisar entrega**, confira o texto, escolha os anexos e baixe o material necessário. O texto revisado e as anotações ficam separados da execução. Guarde a cópia baixada em um local apropriado. A expiração no painel não alcança essa cópia.
5. Quando houver uma correção, confira a versão e o reteste. As propostas de regressão e de atualização da Biblioteca dependem de revisão. O envio do relato ao simulador continua em uma ação própria.

### Solicitar uma Release Note

Use **Release Notes** e escolha um chamado recebido. Você pode fazer isso antes da investigação. Escolha **BUG**, **Melhoria** ou **Atendimento legal** e confirme a solicitação. Se o chamado não exigir uma nota, basta seguir o trabalho sem solicitar. Você pode mudar o tipo ou retirar o pedido.

A fonte é o chamado original, simulado no Mercado Demo. Resultados de testes e relatos técnicos ficam na investigação. Por exemplo, se o pedido descreve falta de estorno e o teste encontra duas solicitações de devolução, o pedido de nota mantém o assunto original. **Em breve** significa que o modelo ainda será definido. Salvar registra sua escolha neste computador. Nenhum texto é gerado ou enviado.


Os guias de [uso no painel](axiom-provas-painel.md), [impacto](axiom-provas-impacto.md) e [conclusão](axiom-provas-conclusao.md) detalham o que o agente recebe e o que o laboratório comprova. Consulte também [gravação](axiom-provas-captura.md), [armazenamento e recuperação](axiom-provas-nucleo.md) e [relatórios e propostas](axiom-provas-entregas.md).

A configuração antiga `AXIOM_MISSION_MAX_USD` deixou de ser usada. Investigações retomadas, revisões e retestes seguem a [mesma regra de esforço](arquitetura/decisoes/2026-12-26-esforco-sem-tetos.md). Para adicionar uma revisão, confirme quem fará a análise.


## Perfil de um produto por arquivo

Use apenas dados sintéticos e alvos de laboratório explicitamente autorizados. Guarde o perfil e o histórico em diretório privado fora da árvore Git e da reserva cega. Aponte AXIOM_PROFILE para um arquivo JSON local. Escolha uma pasta exclusiva em AXIOM_HOME ou use a pasta padrão `.axiom/axiom` do usuário. Quem já tem dados em `.qa-intelligence` continua nela. Para mudar, feche o painel, renomeie a pasta e deixe o nome antigo como atalho. Sem o atalho, os bloqueios de commit dos clones deixam de valer sem aviso. O arquivo axiom.db guarda dados em texto simples. Restrinja o acesso pelo sistema operacional. Não configure dados pessoais, tokens nos campos de negócio ou campos sensíveis. O serviço não tem autenticação multiusuário. Não publique a porta nem a encaminhe.

Exemplo fictício de perfil com IDs numéricos internos do Zoho. Substitua os identificadores antes de usar. A versão deve identificar os componentes efetivamente servidos ao laboratório.

```json
{
  "product": "Produto de ensaio",
  "base": "http://127.0.0.1:9100",
  "zoho": {
    "teamId": "111",
    "projectId": "222",
    "sprintId": "333",
    "host": "sprintsapi.zoho.com",
    "acceptanceField": "UDF_RTEXT1"
  },
  "projects": ["grupo/qa-api", "grupo/qa-web"],
  "items": [
    {
      "id": "444",
      "version": "web-12 + api-15",
      "changes": ["Cálculo e consulta de totais"],
      "coverage": ["Caminho simples"],
      "probes": [
        {"name":"Total com teto", "path":"/sample/combined", "field":"total", "expected":"150"}
      ]
    }
  ]
}
```

Se tiver o link permanente do chamado, inclua o campo opcional `zohoUrl` no item correspondente. Copie o endereço HTTPS da página do chamado no Zoho Sprints, sem credenciais ou tokens. O painel aceita links para `sprints.zoho.com`, `.eu`, `.in`, `.com.au` e `.jp`. O botão **Abrir no Zoho** usa o link fornecido no perfil local. O número do chamado e o texto da descrição não geram um endereço. A demonstração mantém o acesso ao chamado simulado.

O operador fornece ZOHO_SPRINTS_ACCESS_TOKEN e GITLAB_TOKEN ao processo, com acesso de leitura aos itens e projetos autorizados. O perfil não deve conter as credenciais. A aplicação usa o adaptador existente do Zoho para consultar até 20 IDs, respeitando os limites de texto e critérios desse adaptador. A fila é o recorte explícito do perfil. O GitLab.com fornece até dez [pipelines por projeto](https://docs.gitlab.com/api/pipelines/) em até 12 projetos. A leitura ocorre ao iniciar e pelo botão Sincronizar. Confira Conexões se um token expirar ou uma fonte estiver indisponível. Uma lacuna não ativa dados de exemplo. O SHA da suíte não confirma a versão implantada.

Em cada item declare no máximo 12 verificações. Somente GET para o servidor indicado por `http://127.0.0.1:PORTA`, sem redirecionamento, autenticação, travessias, parâmetros de consulta ou comandos de shell. O campo superior da resposta JSON precisa ser um escalar. A comparação usa a representação textual de números, booleanos, nulo ou texto. Evite expectativas vazias. Respostas divergentes entre leituras, erros de transporte, campos ausentes ou falta de versão não provam uma falha repetível. Uma divergência idêntica nas duas leituras prevalece sobre outras lacunas. A aprovação se limita às verificações configuradas, não comprova todos os critérios do produto. A origem de mudanças e cobertura é declarada pelo operador.

## Assistência opcional

Com AXIOM_AGENTS=1, escolha Claude Code ou Codex por execução. Os clientes nativos precisam estar instalados no PATH e autenticados. O modo local permanece disponível. Uma escolha de IA envia título, descrição, critérios e mudanças ao cliente e ao serviço do respectivo fornecedor. Confirme que esse uso é permitido. Pode consumir a franquia ou gerar custo conforme a configuração do cliente. A aplicação não exige chave de API e não repassa tokens de integração no ambiente do processo filho.

A sugestão de riscos aparece em Impacto e Parecer. A IA não recebe permissão de editar arquivos de produto. Somente as verificações configuradas produzem observações. A revisão verifica consistência de registros, sem alegar reprodução independente por outro profissional. O agente não altera a expectativa. Redação do chamado, modelo e estado da automação não substituem evidência.

## Operação e recuperação

O servidor escuta em 127.0.0.1 em porta livre ou na AXIOM_PORT. Uma instância por pasta. Os registros são separados por produto e quadro. Para retirar o acesso a históricos antigos, troque também a pasta de dados. A lista mostra as 100 tentativas mais recentes. Se o processo cair, a tentativa permanece interrompida. Confira o histórico e inicie uma nova execução após revisar versão e dados. Em um perfil por arquivo, as fontes e verificações só mudam no arquivo e exigem reinício. Use uma pasta nova para cada laboratório com permissões diferentes.

O suporte atual cobre consultas ao Zoho, GitLab.com e GitHub Actions, dados de impacto e cobertura declarados, verificações HTTP locais e sugestões dos clientes. A execução de pipelines remotos, edição do produto, publicação de comentários, mutações de teste, alterações de estado e propostas remotas de código ficam fora desse fluxo. Consulte os ADRs [0068](arquitetura/decisoes/0068-axiom.md) e [0071](arquitetura/decisoes/0071-axiom-produtos.md).

## Verificar em desenvolvimento

Rode os testes afetados e `npm run antes-de-enviar` antes do push. Para conferir o painel após compilar, use `node --import tsx --test "tests/unit/axiom-*.test.ts" "tests/integration/axiom*.test.ts" "tests/browser/axiom*.test.ts"`. Os testes dos conectores substituem a rede externa. O navegador usa um servidor de laboratório efêmero. Esses controles não comprovam homologação no quadro de uma equipe.
