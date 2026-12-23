---
name: qa-projeto
description: Cria um projeto de automação isolado para web com Playwright ou Cypress, ou para API com Playwright. Gera specs preventivas declarativas com critério aprovado. Para investigar um defeito no produto, use qa-investigar.
---

# Criar projetos e specs preventivas

Para descobrir e escrever cenários de API, encaminhe a [qa-automatizar-api](../qa-automatizar-api/SKILL.md). Se houver escritas, veja o [perfil com dados](../../docs/automacao-api.md) e prepare o adaptador local antes de exercitar a suíte. Para a estrutura e os apoios de uma suíte de API, siga o [guia de autoria](../../docs/automacao-api-autoria.md).

**Limites de QA.** Frontend e backend são somente leitura, inclusive por ferramentas e subagentes. Use só o espaço autorizado de QA. Cada operação de Git que publique ou registre alterações exige autorização explícita do usuário para o repositório e a branch. Autorizar commit não autoriza push.

1. Confirme o produto, a camada, o executor e a localização de uma área dedicada
   à automação. Use um workspace separado dos repositórios frontend e backend.
2. Leia o [guia de automação](../../docs/automacao-projeto.md). Inicialize um
   workspace novo pelo comando `qa automation project init` e crie um projeto
   independente por camada com `qa automation project create`. Em suíte de API nova, ofereça `--layout v3`, que separa a captura em `tools/infra/`. Não migre uma suíte existente sem pedido. Se houver uma entrega correta identificada, passe o manifesto JSON original ao criar a suíte, antes de medir qualquer valor. Confira a organização e o ambiente da prévia. Só o token de uma suíte antiga não permite conferir esses campos contra a entrega.
3. Reúna os fatos de uma regra por caso. Registre critério, revisão, efeito,
   fonte independente vigente, valor esperado e responsável pela aprovação.
   Use uma suíte `reviewed` para os casos gerados pela IA. Se a IA precisou
   calcular ou inferir o valor, marque `expectedOrigin: "derived"` na fonte
   e peça um exemplo de aceite independente antes de gerar. Preserve essa
   marca ao retomar o caso. Reserve `"explicit"` para exemplos literais.
   Registre também a autorização do laboratório e se o efeito é repetível.
   Antes de escrever, descreva uma falha que manteria a saída observada
   correta e quebraria a regra pedida. Se houver, não atribua a prova
   ao efeito mais amplo. O corpo de uma mutação pode estar certo quando
   a gravação falha. Para persistência, exija leitura posterior autorizada
   da mesma entidade no contexto esperado. Um aviso na tela ou a simples
   repetição do corpo da requisição também não demonstram a gravação.
   Sem acesso à observação necessária, use `gaps: ["observation"]` e
   `blocked` no critério original. Não o substitua por outro mais fácil.
   Só trate a resposta como critério próprio se tiver aprovação para isso.
   Para API imediata em registro fixo, declare [readback](../../docs/automacao-projeto.md#comprovar-gravação-por-releitura)
   nos fatos e crie uma suíte com controle e `reviewed`. Verifique que o
   coletor sabe ler o estado inicial antes da última escrita.
   Para comparar um valor de uma entidade identificada na resposta,
   declare [entity](../../docs/automacao.md#conferir-de-quem-é-o-resultado)
   nos fatos. Confira o ID em cada leitura antes do valor. Na tela, exija
   que o adaptador meça o texto renderizado por `innerText` e descarte
   capturas baseadas no texto oculto do DOM.
   Havendo uma leitura disponível, mas fora do roteiro declarativo,
   siga a autoria direta do guia e mantenha a releitura na prova.
   Quando duas grafias possíveis mudam a comparação literal, confirme
   o formato na fonte ou esclareça a regra antes de gerar.
4. Escreva um roteiro declarativo com a preparação e as ações do caso. Use
   `qa automation project preview` para conferir o roteiro. Casos retomados após esclarecimento exigem `reviewed` após o manifesto na criação. Prefira esse modo também para cenários críticos. Uma resposta nova exige novo exemplo de aceite e nova captura. O responsável pela regra fornece o exemplo do cenário antes da captura conforme o guia de projetos. Em suíte com controle, entregue apenas `probe` ao executor autorizado, preserve a captura independente e informe também o lote no `qa automation project generate`. Em suíte sem controle, identifique o rascunho como não verificado. Não use outro projeto para contornar uma recusa.
   Se a decisão pedir esclarecimento, investigação, teste manual ou indicar
   bloqueio ou duplicidade, comunique o motivo antes de preparar outro caso.
5. Trate `draft: true` como rascunho isolado. Revise o título, o escopo e a
   comparação central. Fixe o `controlToken` da referência correta no escopo
   antes dos testes. Execute em laboratório
   autorizado com dados sintéticos. Onde houver versão de contraste, confira
   que o mesmo teste passa na versão correta e falha na comparação central da
   defeituosa. Registre o resultado e a revisão separadamente.
6. Use `qa automation standards check` e [audite a revisão](../../docs/automacao-auditoria.md)
   com `qa automation audit`. Preserve as exceções, tentativas e resultados
   pendentes. Compare com o [plano original](../../docs/automacao.md#conferir-o-plano-anterior-à-geração) usando `--plan`.
   Exija `coveragePlan.matched: true`, revisão, `pinned-control` e `passed: true` no gate para
   promover o teste. Depois do gate, consulte o [parecer em observação](../../docs/automacao.md#parecer-de-promoção-em-observação), que não substitui o gate. Não declare cobertura só com o êxito do executor ou da auditoria.

**Conteúdo da suíte.** Entregue README, contrato de API, `REGRAS.md` e `COBERTURA.md` conforme o [guia de manutenção](../../docs/automacao-manutencao-suite.md). Deixe fora dela dados de ensaio, notas de revisão, guias de agentes e pareceres. Os arquivos da [conferência dos esperados](../../docs/automacao-esperados.md) ficam na área de QA, sob guarda de quem opera.

**Fronteiras do projeto.** Leia o manifesto da entrega. Para gerar uma spec preventiva, confira o critério aprovado e sua fonte. Grave somente no workspace criado por `qa automation project init`. A suíte guarda o perfil do executor, o `tools/` oficial e as specs. O perfil da entrega continua descrito no manifesto. Cite a regra por ID e revisão sem copiar trechos do acervo, catálogos ou sessões para a suíte. A [consulta por critério](../../docs/mapa-cobertura.md#consultar-um-critério) é opcional e só leitura. Exige adesão explícita do operador, fonte e escopo autorizados e a mesma entrega. Nunca a use em avaliação cega. Uma resposta `unavailable` ou a falta de acesso deixa a regra como desconhecida e pede a fonte ao responsável. Atualizações de `tools/` vão para a [qa-atualizar](../qa-atualizar/SKILL.md) e o README para a [qa-documentar](../qa-documentar/SKILL.md).

Exemplo de pedido aplicável: “Crie uma suíte Cypress para a loja e automatize a
cotação do critério C-01 aprovado no laboratório”.

Pedido para `qa-investigar`: “A cotação está errada perto do limite. Reproduza
a divergência e determine o primeiro efeito incorreto”.
