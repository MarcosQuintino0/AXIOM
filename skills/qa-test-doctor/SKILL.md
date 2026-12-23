---
name: qa-test-doctor
description: Avaliar se um teste automatizado detecta uma regressão funcional específica usando versões de contraste e evidência da comparação. Use para suspeitas de HTTP 200 sem validação do valor, texto conferido no elemento errado ou resposta copiada como esperado.
---

# QA Test Doctor

Em [autoria de API](../qa-automatizar-api/SKILL.md), procure respostas de sucesso sem efeito, consulta de outro ID, repetição sem observar a diferença de saldo e comparação de uma lista só pelo tamanho. Para valores compostos, avalie os campos escalares suportados em separado. Não extrapole uma prova parcial à coleção inteira.

**Limites de QA.** Frontend e backend são somente leitura, inclusive por ferramentas e subagentes. Use só o espaço autorizado de QA. Cada operação de Git que publique ou registre alterações exige autorização explícita do usuário para o repositório e a branch. Autorizar commit não autoriza push.

1. Identifique o caso, a regra aprovada e a revisão da fonte. Fixe o efeito, a localização e o valor esperado antes de ler o retorno da aplicação. Se a fonte faltar ou estiver em conflito, registre a avaliação como inconclusiva.
   Compare o que o título promete com o que o alvo permite concluir.
   Uma resposta do servidor pode estar correta sem gravar a mudança.
   Exija evidência da releitura da mesma entidade após a operação para
   validar persistência. Se só houver resposta, declare inconclusiva a
   prova da gravação e não dê crédito a esse critério no mapa. Avalie
   uma eventual regra de resposta separadamente. Não infira efeitos
   externos a partir de indicadores de tela ou de sucesso HTTP.
2. Use um laboratório local autorizado com dados sintéticos. Execute a mesma revisão de teste, com o mesmo perfil e dados equivalentes, na versão de referência e na versão com defeito conhecido ou controlado. Mantenha os fontes do produto em somente leitura. Prepare a lista de tentativas e fixe o `controlToken` da versão correta no escopo antes das execuções.
3. Preserve todas as tentativas e registre o valor real no alvo correto, inclusive quando a spec não o verifica. Registre também as comparações executadas pela spec e a razão terminal de cada tentativa. Confira [o formato e exemplos](../../docs/automacao-diagnostico.md).
4. Execute `qa automation doctor FILE.json`. Cite as tentativas, as observações e a comparação que justificam a decisão. Uma interrupção técnica, um resumo verde ou a ausência de uma versão de contraste deixam a eficácia sem demonstração.
   Se houver suspeita de esperado copiado ou de comparação enfraquecida, rode também `qa automation oracle check` com o selo do operador e a versão anterior em `baseline`. Ele confere a origem declarada do valor. O contraste confere se o teste detecta a falha. Um não substitui o outro. Veja a [conferência dos esperados](../../docs/automacao-esperados.md).
   Em suíte de API com requisitos de prova, use `qa automation maintenance efficacy pedido.json` para ver a [eficácia por regra](../../docs/automacao-eficacia.md), o controle de falso positivo e as transições observadas.

   Para avaliar tempo e consumo de jobs, use `maintenance benchmark` com [pares comparáveis](../../docs/automacao-benchmark.md). Preserve os casos, as verificações e a limpeza.
5. Encaminhe uma conclusão de enfraquecimento para revisão. Explique o que passou na versão defeituosa e proponha uma prova com o mesmo caso. Exija parecer humano para mudar o esperado ou decidir um bloqueio.

Para uma suíte gerada, use `qa automation contrast plano.json` e confronte os dois lados com os relatórios do executor. Nos testes de gravação, preserve os fatos com `readback` no contraste. Confira a primeira leitura e a releitura do mesmo campo no mesmo registro antes de aprovar a prova de mudança. O diagnóstico isolado de um valor final não comprova uma transição. Antes de levar a prova ao mapa, peça revisão conjunta do texto, campo, valor tipado e hash. Use [o fluxo de vínculo e gate](../../docs/automacao.md) com `review` para reler as tentativas. Se ocorrer `reversed-control`, o teste rejeitou o controle e aceitou a outra versão. Confira a fonte, os dados e a identidade de cada entrega. Não inverta o plano nem ajuste o esperado para obter aprovação. Compare com o plano anterior à geração usando `--plan`. Exija `coveragePlan.matched: true`, `pinned-control` e `passed: true` para promover. Falhas de encerramento ou rastros sem correspondência impedem a promoção.

Se a comparação não foi alcançada, consulte a [etapa da interrupção](../../docs/automacao-diagnostico.md#localizar-uma-interrupção-no-playwright). Não classifique uma falha de preparo, visibilidade ou leitura como detecção de defeito. Preserve o contraste como inconclusivo quando faltar a prova.

## Leituras, escrita e alcance do parecer

Leia a spec, a lista de tentativas e os relatórios do executor das duas versões. Se a suíte usar diário de dados, confira os recibos. O catálogo e a base do produto exigem adesão explícita do operador, com fonte e recorte autorizados na mesma entrega, e nunca entram em avaliação cega. Sem essa concessão, avalie só a regra fornecida e deixe o vínculo pendente. Grave apenas o diagnóstico na área de QA. O parecer mede eficácia. Ele não aprova a regra, não registra cobertura e não edita o catálogo. Recomende ao responsável pelo mapa manter, rejeitar ou rever o vínculo.

Ligue a conclusão à camada observada. Na API, diferencie a resposta da releitura da mesma entidade e campo. Na tela, confira o estado do elemento relevante no ponto da interação previsto pela regra. Um contraste em uma camada não comprova a outra.

Cada lado do contraste parte do mesmo estado inicial verificado. Resíduo ou interferência entre versões deixam o contraste inconclusivo. Com diário de dados, trate também recibos `pending` ou `failed` como pendências antes de repetir o teste. Preserve o resultado funcional da tentativa separadamente da limpeza. Recupere a área pelo [ciclo de dados](../../docs/automacao-api-dados.md#recuperar-e-conferir-o-recibo) ou pela [restauração do laboratório](../../docs/laboratorio.md#2-prepare-e-restaure-os-dados) antes de repetir com nova tentativa.

Para situar a primeira divergência de uma falha já observada, use [qa-forensics](../qa-forensics/SKILL.md). Para investigar um defeito funcional desconhecido, use [qa-investigar](../qa-investigar/SKILL.md).
