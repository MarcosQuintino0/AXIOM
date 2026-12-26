---
name: qa-automatizar
description: Decidir se vale automatizar uma regra funcional, coordenar pedidos mistos de tela e API ou validar uma regressão confirmada.
---

Com `QA_PRODUCT_REGISTRY` em missão funcional, use a [entrada por produto](../../docs/produto.md) se o pedido ainda não foi preparado. Se já recebeu o fluxo, aproveite as referências e passe evidências e lacunas à próxima etapa.

# Decidir o que automatizar

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push.

## Encaminhar por camada

Para criar ou ampliar testes de API, use [qa-automatizar-api](../qa-automatizar-api/SKILL.md). Para criar ou ampliar testes de tela, use [qa-automatizar-tela](../qa-automatizar-tela/SKILL.md). Em pedidos mistos, separe os efeitos por camada, cada uma em sua suíte. Compartilhe a revisão da regra, sem transferir o crédito de cobertura entre camadas. Aplique as decisões abaixo também nas chamadas diretas da especialista.

## Receber o critério sem alterar a base

Para descobrir comparações existentes antes de distribuir o trabalho, o [mapa por assunto](../../docs/mapa-cobertura.md#localizar-trabalho-por-assunto) é opcional. Use `product-map work` só em pedido direto assistido com entrega exata, catálogo, base, inventário e sessões concedidos. Em avaliação cega ou delegação, pule essa consulta. Confirme o enunciado na fonte revisada e a prova por camada com `product-map criterion`. Uma pista, uma execução manual ou um teste de outra camada não comprovam a automação procurada.

Na decisão direta ou delegada, o critério chega por uma de duas vias. Com fonte e recorte autorizados, consulte somente leitura com `npm run --silent knowledge:local -- context PASTA scope.json catalog.json plan "efeito"` e confira as citações e a revisão de cada critério na fonte vigente. Sem essa autorização, use apenas o critério citado no pedido, com fonte e revisão. Na delegação, repasse o mesmo contexto citado e sua revisão, sem consultar de novo nem ampliar o recorte. Esta skill não grava no acervo nem no mapa. Propostas de regra seguem para a qa-onboarding e vínculos para o responsável pelo mapa. Critério sem revisão aprovada não gera teste permanente: use `clarify`. Ao receber o retorno, confirme que cada teste cita o mesmo critério e revisão. Em avaliação cega, não consulte a base.

## Decidir por efeito, produto e camada

Informe decisão, evidência e próximo passo para cada pedido. Para executar testes existentes, encaminhe à qa-regressao.

1. Sem laboratório autorizado, `blocked`. Nunca execute em produção. Use dados sintéticos, isolamento e limpeza verificável.
2. Reconstrua o esperado pela fonte vigente e independente. Registre a condição, a revisão e o responsável. Não invente aprovações. Explique a fórmula, unidades, instante e estado inicial. Confira totais, parcelas usadas, exclusões e saldo.
3. Confira todas as evidências das mesmas condições e revisão, mesmo com resumo favorável. Antes de declarar uma divergência, identifique a evidência de cada condição necessária para aplicar a regra àquele registro. Se o próximo passo ainda for confirmar se a regra se aplica, use `clarify` e pergunte pela condição faltante. Com as condições confirmadas e uma resposta contraditória, use `investigate`, inclusive em duplicatas. Na justificativa, informe o esperado, o ocorrido e como verificar a origem da diferença no registro afetado. Preserve os dois valores e suspenda a geração até esclarecer a divergência. Divergência só em snapshot ou implementação exige `clarify`. Nunca copie a saída do produto como regra.
4. Use `skip` para prova ativa equivalente na mesma camada, contexto e revisão, citando-a, ou tarefa descartável sem risco recorrente. Raridade com impacto alto pode justificar o teste. Separe julgamento humano (`manual`) de efeitos objetivos. Dependência incontrolável ou falta de observação confiável exige `blocked`.
5. Fonte ausente, desatualizada ou conflitante exige `clarify`. Só recomende `automate` para efeito objetivo, relevante, repetível, isolado e com regra aprovada. Declare o erro plausível que a comparação deve distinguir.

Quando precisar calcular, combinar valores ou escolher entre alternativas, registre `expectedOrigin: "derived"` na fonte normativa com `expected`. Confira a operação inversa e se o valor final usa a alternativa escolhida. O autor da fórmula não aprovou automaticamente seu cálculo. Use uma suíte `reviewed`, com aceite produzido separadamente, sem revelar sua resposta ao revisor. Use `"explicit"` só quando a fonte trouxer aquele valor para o mesmo exemplo. Uma lacuna de regra continua sem esperado. Pergunte pelo critério em aberto sem restringir a resposta a opções que você imaginou.

Use `observed` para a medição exata, sem converter um relato em transcrição. Se a regra aprovada já determina o texto e o relato é compatível, a falta de transcrição não impede propor o teste. Leia o campo no controle antes de gerar. Preserve qualquer divergência comprovada.

Antes de seguir, confira que cada campo JSON aparece apenas uma vez no mesmo objeto. Corrija ambiguidades na origem. Não use um segundo caminho para o mesmo documento como confirmação independente. O comando reconhece variantes relativas simples, como `./docs/frete.md` e `docs/frete.md`. Verifique também cópias, links e fontes que apenas repetem o produto.

Se o aceite divergir (`acceptance-disagrees`), preserve-o e suspenda a emissão. Somente para erro de cálculo com regra única, peça uma [segunda leitura independente](../../docs/automacao-projeto.md#corrigir-um-erro-de-cálculo-no-aceite) e uma correção justificada pelo revisor original. Separe as respostas e oculte a proposta e a medição. Nunca decida por maioria. Sem correção expressa, com dúvida de regra ou com proposta errada, mantenha a pendência. Registre os dois hashes na emissão. Uma referência que diverge continua exigindo investigação.

## Antes de autorizar, procure duas falhas na prova

- **Falta a regra de decisão?** Separe valores conhecidos da condição que os transforma no resultado. Se duas políticas plausíveis derem respostas diferentes, peça o critério com `clarify`. Exemplo: saber a idade e a data do evento não define a elegibilidade sem o limite e a data de corte. Refaça essa verificação após cada resposta. Se a comparação exige um literal, esclareça tipo ou grafia quando a fonte admitir variantes que mudem o veredito.
- **O teste passaria se o efeito pedido falhasse?** Fixe onde e quando o efeito é observável. Uma resposta correta pode coexistir com perda de dados. Para provar gravação, confirme o estado inicial distinto, escreva e releia a mesma entidade por uma via independente. Se não houver leitura autorizada, bloqueie esse critério com `gaps: ["observation"]`. Não reduza o pedido ao corpo da resposta. Se o próprio corpo for o único critério, teste-o diretamente. Se a resposta identifica a entidade, confira a identidade além do valor. Registre `entity` nos fatos de API quando o contrato permitir. Na tela, leia o texto renderizado, inclusive antes do clique. Para efeitos externos, exija evidência no destino solicitado.

## Perguntar só o que muda a decisão

Antes de perguntar, imagine que o responsável responda apenas ao que você escreveu. Se vier só o dado ou estado, a regra já determina um único efeito? Se vier só a regra, já sabe aplicá-la a este registro? Identifique de uma vez as lacunas independentes que mudam a decisão. Agrupe as perguntas por categoria. Peça em `rule` a política que vale para outros casos, em `input` os dados desta operação e em `precondition` o estado ou configuração que a antecedem. Quando uma resposta decidir se outra pergunta é necessária, resolva a primeira e reavalie. Não sugira o esperado, não pergunte sobre condições hipotéticas sem respaldo e fixe identificadores auxiliares livres antes da revisão.

Identifique quem determina o fato que falta. Se a política do produto define como decidir em outros casos, peça a regra (rule). Se o solicitante escolheu o que executar neste pedido, confirme essa escolha (input). Duas opções válidas não dão ao QA liberdade de escolher pelo solicitante. Escolha você mesmo apenas os dados deixados livres no escopo do teste. Se a ação ainda não tivesse sido pedida, qual fato sobre o registro ou o ambiente já existiria e teria de ser conferido ou preparado? Peça esse estado em precondition, mesmo se for preciso digitá-lo. Se a pergunta juntar condições, verifique se um “não” ainda deixa dúvida sobre qual delas preparar. Desfaça referências ambíguas antes de presumir a qual registro se aplicam. Peça só o necessário para executar a ação e identificar o efeito.

Quando faltar apenas o estado inicial para comprovar uma alteração em API, preserve a rota e peça a [confirmação tipada](../../docs/automacao-projeto.md#confirmar-o-estado-inicial-sem-perder-a-releitura) com `readback.initialFrom: "precondition"`. Mantenha a leitura inicial e a posterior no teste.

Registre `gaps` e as perguntas em `followUp.questions` nos [fatos](../../docs/automacao.md). Sem meio de observar, marque `observation` e bloqueie. Enquanto houver lacuna material, não conclua que a diferença é bug.

Se uma fórmula já aprovada depende de um dado ou pré-condição ausente, registre a fonte, o responsável e `expectedOrigin: "after-reply"` sem `expected` antes de perguntar. O parecer fará o cálculo com a resposta. Um dado confirmado não aprova uma regra ausente. Se a própria regra não estiver definida, pergunte por ela em `rule`. Nunca declare a fórmula aprovada apenas para retomar um pedido.

Rode `qa automation decide fatos.json`. Preserve o original e anexe a resposta autorizada em `reply` no mesmo pedido. Se ela repetir a dúvida, citar só a tela ou responder parcialmente, mantenha a pendência. Um revisor diferente reconstrói a expectativa sem ver a proposta nem a medição. Registre o parecer aprovado em `ruling`. Reavalie todas as evidências, inclusive se a resposta revelar defeito. Nunca apague lacunas ou troque a fonte para obter aprovação.

Se a revisão levantar uma dúvida nova, preserve a proposta inicial como pendente. Volte à fonte e abra a pergunta com os fatos que já estavam comprovados. Antes de liberar, aplique a resposta ao mesmo registro, período e condição. Se faltar outra regra, mantenha a pendência e faça uma nova pergunta.

Confira cada condição pedida. Quando a resposta aprovada resolver categorias inteiras e omitir outras, preserve o que foi confirmado e peça as categorias em `pending`. Se faltar parte da resposta dentro de uma categoria, use `draft` e peça o complemento. A CLI não avalia a suficiência do texto. Confira o [motivo da pendência](../../docs/automacao.md#conferir-o-que-falta-responder) antes de repetir uma pergunta.

Se chegar uma medição exata depois da pergunta, guarde-a em [`followUp.measurement`](../../docs/automacao.md#medição-recebida-depois-da-pergunta). Preserve o `observed` original. Solicite o parecer com a regra, os dados e a resposta, ocultando ambas as medições. Confira o novo `replyToken`. Uma divergência confirmada em qualquer medição exige investigação.

## Fontes, escrita e crédito por camada

Leia o pedido, os fatos, a suíte de QA e as fontes concedidas na missão. A base do produto, a [consulta por critério](../../docs/mapa-cobertura.md#consultar-um-critério) e o [risco planejado](../../docs/risco-planejado.md) exigem adesão explícita do operador, com fonte e recorte autorizados na mesma entrega. Em avaliação cega, não acesse material privado. Sem essa concessão ou com resposta `unavailable`, prossiga com as fontes da missão e registre a cobertura como desconhecida.

Grave apenas fatos, specs, capturas e recibos na área de QA. Respeite produtos somente leitura e as concessões existentes. Não edite catálogo, acervo ou sessões de outra missão. A regra pertence ao conhecimento revisado do produto. Esta skill decide e propõe vínculos. O executor, o diário de dados e o mapa registram o que ocorreu. Um risco planejado indica o que examinar e não comprova o efeito.

Ligue cada critério ao efeito exercitado e à comparação que o observa na mesma camada, entrega e revisão. Na API, compare o campo da resposta para regras de resposta, releia a entidade para persistência e confira o destino para efeitos externos. Na tela, compare o estado observável do alvo após a ação pertinente. Para comprovar gravação, inclua a releitura autorizada. Um passo de tela não dá crédito ao critério de API, nem o inverso. Título, rota chamada, HTTP de sucesso, resumo verde, vínculo `declared` ou execução de outra revisão não contam como cobertura. `not-run` e `inconclusive` nunca equivalem a aprovação.

Se a suíte já usa o [ciclo de dados](../../docs/automacao-api-dados.md), compartilhe o diário entre trabalhadores de API e de tela que alterem as mesmas áreas. Com recibo `pending` ou `failed`, mantenha a área reservada e [recupere pelo supervisor](../../docs/automacao-api-dados.md#recuperar-e-conferir-o-recibo) antes de repetir com nova tentativa. Sem esse ciclo, siga a [restauração do laboratório](../../docs/laboratorio.md#2-prepare-e-restaure-os-dados). Registre o resultado funcional e a limpeza separadamente.

## Teste preventivo

Confira os fatos com `qa automation decide`. O comando não autentica fontes. Resolva qualquer desacordo antes de gerar. Use a suíte de QA criada pela qa-projeto e o [procedimento de geração](../../docs/automacao-projeto.md). Use uma suíte `reviewed` para as specs geradas pela IA, mesmo com um exemplo literal. Retomadas e valores derivados exigem esse modo também no comando. Preserve o exemplo independente em `docs/acceptance/<scenarioToken>.json`, a proposta e a referência fixada antes de medir. Nunca derive o exemplo do teste ou da captura.

Com referência confiável, use `project preview`, envie só `probe` ao executor autorizado e passe a captura original a `qa automation project generate`. Uma recusa não permite trocar de suíte nem de esperado. Na autoria direta, [confira a origem dos esperados](../../docs/automacao-esperados.md) com `qa automation oracle check` antes do gate. Sem controle confiável, mantenha a proposta nos fatos, sem gerar a spec. Um exemplo e uma entrega podem reproduzir o mesmo erro.

Dê à spec um título com condição e efeito. Reserve o sufixo `[ID]` para o gerador. Para citar um literal entre colchetes, coloque-o no meio da frase ou entre aspas. Mantenha a comparação de negócio visível, seletores e clientes separados. Verifique limites, alvo, tipo, dados e operação. Para gravação de recurso fixo em API, use [readback](../../docs/automacao-projeto.md#comprovar-gravação-por-releitura) em suíte `reviewed`. Se a prova se limita ao retorno, omita a chave `readback` por inteiro. Nunca preencha essa chave com `null`. Se precisar escrever diretamente, siga as [orientações de autoria](../../docs/automacao-projeto.md#quando-a-operação-exigir-autoria-direta).

Se a última ação for um clique, colete `probe.operation.beforeClick` antes dele e `probe.subject` depois, no mesmo rastro. Use `null` antes só para ausência ou invisibilidade confirmada. Texto inalterado não comprova o clique. Se o valor puder continuar igual ou mudar sozinho, peça outro sinal ligado à ação e use autoria direta. Preserve a tentativa inconclusiva.

`draft: true` exige revisão. Envie a comparação à qa-test-doctor. Preserve tentativas e exija que o mesmo código passe no controle e falhe na asserção central do contraste. Falha de preparo ou repetição até passar não comprova eficácia. Fixe `controlToken` no escopo. Em `reversed-control`, suspenda e confira a regra sem trocar rótulos. Antes de gerar a suíte, guarde o [plano de critérios e tentativas](../../docs/automacao.md#conferir-o-plano-anterior-à-geração). Para promover, exija revisão e gate com `--plan`, `coveragePlan.matched: true`, `verification: "pinned-control"` e `passed: true`. Fixe `dataMode` e `proof` no plano antes de gerar e mantenha o ID de cada critério no plano, no escopo e no parecer. [Divida por camada](../../docs/automacao.md#parecer-de-promoção-em-observação) uma entrega com tela e escrita de API. Após o gate, rode o [parecer em observação](../../docs/automacao.md#parecer-de-promoção-em-observação) e trate cada motivo com o responsável indicado. Ele não substitui o gate nem registra aceite humano.

## Regressão permanente de um defeito confirmado

Use `bug F1` e `retest F1` para rever o efeito confirmado, a referência do esperado e as versões. Reduza o caso ao menor fluxo que observe o defeito. Prepare dados sintéticos e repetíveis. Prefira alvos estáveis e condições observáveis. Use asserções que demonstrem a preparação e a regra funcional. Termine com a asserção central da regressão.

Registre `title`, `reviewer`, `rationale`, `fixture`, `synthetic` e `steps` em um JSON conforme `docs/ciclo.md`. Revise todo o conteúdo antes de marcar `synthetic: true`. Execute `automate F1 regressao.json` com as duas versões locais acessíveis. O registro `validated` comprova a falha na asserção central da versão defeituosa, aprovação na versão corrigida e geração do arquivo. Revise o teste e use `QA_BASE_URL` para executá-lo com Node no projeto de automação autorizado. Gere testes somente em qa-regressions/ na pasta de QA.
