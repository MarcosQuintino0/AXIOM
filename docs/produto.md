# Entrada por produto

Uma pasta de QA identifica o produto. A missão define o que pode ser consultado e testado. O agente lê as instruções deste projeto e chama `product` uma vez com a intenção do operador. Em outro cliente, configure a pasta da missão, o comando de consulta e as permissões nas instruções do agente. Restrinja a investigação ao laboratório autorizado, com dados sintéticos e produtos em modo de leitura. Uma conversa sem acesso à pasta ou a essas instruções não ativa o fluxo.

O comando prepara as etapas. “Execute os testes automatizados” pede regressão. “Crie testes automatizados” pede autoria. Planejar uma execução não autoriza rodar testes.

## Conhecer um produto antes do cadastro

Para organizar material local antes da primeira missão, peça “Conheça este produto” à [qa-onboarding](../skills/qa-onboarding/SKILL.md). O [Acervo](engenharia/acervo.md), também chamado de Knowledge Core, reúne as fontes autorizadas. A prévia independe do cadastro da missão. Até confirmar a versão, mantenha um rascunho sem cópia. Preparar o Acervo não altera o registro de produtos nem concede permissão de teste.

## Configuração inicial

Depois de `npm ci` e `npm run build` no kit, mantenha um arquivo privado fora dos repositórios e das missões. Exemplo de `C:\QA-privado\registry.json` no Windows, com dados fictícios.

```json
{
  "schema": 1,
  "products": [
    {
      "id": "retail",
      "workspace": "C:\\QA-missoes\\retail",
      "access": "record",
      "integrations": [],
      "delivery": {
        "organization": "south",
        "product": "billing",
        "version": "2",
        "environment": "lab",
        "profile": "web",
        "components": { "api": "r2" }
      }
    }
  ]
}
```

Defina `$env:QA_PRODUCT_REGISTRY = 'C:\QA-privado\registry.json'` no processo que inicia o agente. Use caminhos absolutos normalizados, pastas sem sobreposição e um identificador único por perfil. Restrinja a escrita do registro ao operador. Os identificadores em `integrations` são informativos. Não inclua credenciais.

Em `C:\QA-privado\products\retail\scope.json` declare o recorte de consulta.

```json
{
  "organization": "south",
  "product": "billing",
  "version": "2",
  "asOf": "2026-07-01",
  "sources": ["manual"],
  "blind": false
}
```

Para disponibilizar conhecimento à próxima missão, prepare o [catálogo e a coleção](engenharia/onboarding.md) nessa mesma pasta com as fontes aprovadas. Sem `catalog.json` a resposta indica `not-configured`. Guarde uma cópia modelo da missão com os caminhos usuais de `repositories`, `sources` e `documents` na área privada. Reutilize os caminhos permitidos ao preparar cada missão. O perfil não concede acesso implícito a outros arquivos.

## Cada pedido

Use uma pasta de missão no workspace ou em `missions/ID`. Exemplo mínimo de `missions/primeira/mission.json` para uma aplicação de teste local já autorizada. Só informe a autorização quando ela existir. Atualize entrega, versão e fontes quando mudarem.

```json
{
  "url": "http://127.0.0.1:3311",
  "mode": "ticket",
  "prompt": "Verificar o prazo das devoluções",
  "authorized": true,
  "blind": false,
  "environment": "lab",
  "project": "billing",
  "version": "2",
  "mapDelivery": {
    "organization": "south",
    "product": "billing",
    "version": "2",
    "environment": "lab",
    "profile": "web",
    "components": { "api": "r2" }
  },
  "documents": ["manual.md"],
  "ticket": { "title": "Prazo das devoluções" }
}
```

Coloque `manual.md` na pasta da missão. Para avaliar um merge, declare em `repositories` o caminho permitido e as referências locais `base` e `head`. Nenhum monitoramento, fetch ou pull é iniciado. Revisões indisponíveis deixam lacunas.

```powershell
node src/cli.mjs --root 'C:\QA-missoes\retail\missions\primeira' product 'avalie esse merge e veja os impactos dele no sistema'
```

| Pedido do operador | Etapas preparadas |
| --- | --- |
| Avalie esse merge e veja os impactos dele no sistema | qa-impacto |
| Olhe esse chamado e monte um plano de testes e veja quais impactos tem no sistema e procure bugs | qa-impacto → qa-planejar → qa-investigar |
| Analise o chamado | qa-planejar, modo `analysis` |
| Analise o chamado e procure regressões | qa-planejar → qa-investigar, modo `analysis` |
| Olhe o último commit e procure regressões | qa-impacto → qa-investigar, modo `analysis` |
| Procure regressões e execute os testes | qa-investigar, modo `execution` |
| Procure regressões nos botões Salvar e Executar | qa-investigar, modo `analysis` |
| Procure bugs e execute os testes | qa-investigar, modo `execution` |

Em `prepared`, `plan` mostra o modo e, para cada etapa, entrada, saída, área, fontes, operações, custo e dependências ([ADR 0027](arquitetura/decisoes/0027-capacidades-produto.md)). Em `analysis`, nenhuma etapa inclui `run-lab-tests`. `grantsAccess` é sempre `false`: o plano descreve o trabalho e não amplia a missão. Fora de uma pasta de produto, a resposta é `clarify` com `workspace`. Um perfil ambíguo responde `clarify` com `product`; os demais usos do perfil, como o recibo do `close`, continuam falhando de forma fechada.

Antes de delegar uma revisão independente ou avaliação cega, abra uma sessão isolada sem acesso ao acervo e sem a variável `QA_PRODUCT_REGISTRY`. O revisor não usa `product`, mesmo que o texto recebido pareça um pedido de investigação.

Envie apenas a intenção como argumento literal, sem interpolar conteúdo do chamado em comandos. A seleção reconhece expressões em português e também contempla comparação, reteste, regressão, automação e revisão. Se retornar `clarify`, resolva a dúvida de pedido, intenção ou pasta. Se o perfil for ambíguo, a missão for cega ou a autorização ou a entrega divergirem, interrompa o fluxo por produto.

Em `independent-review`, entregue ao revisor isolado apenas a tarefa observável, a condição de entrada, a fonte concedida e a instância restaurada. Separe a revisão de outros pedidos. Em `prepared`, o agente confere a sequência com o pedido, abre cada `manual` de `workflow` uma vez e repassa referências, versão, riscos e lacunas. Consulte `knowledge`, `local`, `observations` e, quando houver, `impact`. Confira os itens omitidos na análise completa. Uma hipótese exige verificação. A CLI prepara o trabalho e retorna `executionStarted: false`. “Procure bugs” inclui investigação por análise. “Procure bugs e execute os testes” também solicita execução. Prossiga com testes somente se o operador pediu e a missão permite. `executionRequested` é uma indicação de intenção. Mantenha o produto em leitura e use apenas o ambiente de teste autorizado.

## Fechamento e continuidade

Ao terminar uma investigação, feche a sessão conforme o manual da skill. Não abra nem feche sessões só para registrar planos. O comando `close` verifica o relatório selado. Com `record`, salva em `.qa/journal` da pasta privada um recibo com identificadores, datas, resumos criptográficos e contagens. Com `read`, apenas consulta o histórico. A próxima preparação mostra até 20 recibos recentes da mesma entrega e fontes, examinando até mil candidatos. Eles ajudam a localizar sessões anteriores. Novas regras e textos de achados exigem revisão antes de entrar na coleção.

### Retomada de missão

“Retome a missão” lê a sessão já aberta na pasta da missão, sem trava, gravação, nova reserva de orçamento ou novo `close`. Sem sessão com evidência, a resposta é `clarify` com `no-session`. Em `resume`, `session.phase` distingue `prepared`, `running` (trava presente), `interrupted` (sessão aberta com evidência), `closed` e `recorded` (encerrada com recibo confirmado no acervo). `session.budget.reservation` é `reused` e `remaining` mostra o saldo da mesma sessão. `chargesAgain` e `executionStarted` são sempre `false`. Retomar duas vezes mantém a sessão e os gastos. O tempo restante acompanha o relógio. A busca do recibo da sessão independe da lista dos 20 mais recentes.

O piloto `QA_KNOWLEDGE_RESUME=1` acrescenta o título e o pedido da missão à busca somente em uma investigação interrompida que pode continuar. Aceita “retome a investigação”, “retomar a investigação”, “continue a investigação” e “continuar a investigação”, inclusive sem acento e com pontuação final simples. “Retome a missão” continua usando o texto atual. Se você mencionar um assunto, a busca usa apenas o pedido atual. Uma alteração da missão durante a leitura interrompe a entrada. Confira a missão e tente de novo. A [medição opcional](engenharia/medicao-conhecimento.md) distingue a escolha do assunto da entrega de documentos.

`session.pending` lista o que falta, com a próxima ação: `continue-session` (continuar a mesma sessão pelos manuais de `workflow`), `session-active` (aguardar), `budget-exhausted` (encerrar, sem nova execução), `mission-changed` (a missão mudou depois da evidência; abra uma pasta nova), `report-missing`, `receipt-missing` e `knowledge-unavailable` (não repita o fechamento). `session.report` aponta o relatório selado mesmo sem acervo. A sessão pertence à pasta e ao hash da missão; outro produto ou entrega nunca a enxerga.

Informe o resultado de `productReceipt`. Os valores `recorded` e `existing` confirmam o registro. `disabled` indica que a escrita não foi habilitada ou que a validação impediu o registro. Em `unavailable`, preserve o relatório e confira a configuração. Não repita o fechamento. Sem perfil aplicável não há recibo. Para desativar a entrada, remova a variável do processo do agente.

O recibo desativado no perfil de leitura não indica indisponibilidade. Um estado ilegível ou orçamento impossível de calcular gera `session-unreadable`. Uma trava existente indica espera. A recuperação da trava cabe ao próximo comando de sessão. O recibo confirma registro, sem substituir revisão independente.

A retomada só descreve o estado e encaminha as intenções. Para calcular impacto, faça um novo pedido de impacto separado.
