# Criar testes funcionais de API

Use [qa-automatizar-api](../skills/qa-automatizar-api/SKILL.md) com o objetivo do QA, por exemplo “Automatize a API de reservas”. A skill orienta o agente a selecionar riscos, escrever e revisar uma suíte de QA. A CLI lê artefatos locais e valida decisões. Ela não chama um modelo, assume uma autorização nem inicia o produto.

[Contratos da V3](automacao-v3.md) · [Mapa e manutenção](automacao-manutencao.md) · [Planejar por risco](automacao-risco.md) · [Conferir os esperados](automacao-esperados.md) · [Guia de autoria](automacao-api-autoria.md) · [Diário de revisão](automacao-api-fluxo.md) · [Massa e recuperação](automacao-api-dados.md) · [Exemplo SQL](automacao-api-sqlite.md) · [Captura direta](automacao-api-captura.md) · [Como medir as 51 metas](automacao-api-metricas.md)

## Preparação

Use Node 24 e o pacote compilado. No checkout, substitua `qa` por `node src/cli.mjs`. Use `--root` antes de `automation` para indicar a área de QA. Selecione uma instância local autorizada com dados sintéticos, dependências simuladas e permissão por operação. Nunca execute em produção ou escreva arquivos no produto. Grave cada revisão de entrada e saída em área isolada. Os nomes de arquivos abaixo são exemplos.

```powershell
qa --root C:/qa automation api discover fontes.json --catalog catalogo.json api=C:/apps/exemplo
qa --root C:/qa automation api workflow fluxo.json
qa --root C:/qa automation project init C:/suites-de-qa
qa --root C:/qa automation project create C:/suites-de-qa api reservas-api reservas controle.json reviewed --with-data
```

O primeiro comando aceita o [manifesto de inventário](mapa-cobertura.md) e um catálogo opcional da mesma entrega. Conceda explicitamente cada raiz externa de leitura. Sem catálogo, omita `--catalog catalogo.json`. Dados ausentes, parciais ou obsoletos permanecem visíveis. O relatório traz operações explícitas, efeitos sem operação, sinais contextuais e fontes de cada proposta. Correspondência literal apenas. `possibleAliases` exige revisão de parâmetros, serviço e prefixo antes de unir operações. Um cliente gerado, um título de teste e uma operação OpenAPI são pistas, não regras aprovadas.

Sem OpenAPI, as fontes Java e Python também geram [pistas de rotas e validadores](automacao-pistas-codigo.md). São pistas não revisadas. Um prefixo que o código não prova fica marcado como parcial.

Para OpenAPI JSON, confira códigos de resposta, parâmetros, campos obrigatórios e limites. O leitor resolve referências locais simples no documento, com até dez saltos. Referências externas, combinações, ciclos, chaves irmãs de `$ref` e tipos não representados ficam para revisão. Examine a fonte quando `review`, `parametersTruncated` ou `fieldsTruncated` estiverem presentes e verdadeiros. Os limites são 40 parâmetros por lista e 60 propriedades por objeto. A ausência de uma pista não dispensa o efeito. Enum, exemplos e valores padrão não determinam por si o resultado de uma ação.

No exemplo sintético do projeto, use `qa --root examples/product-map automation api discover sources.json --catalog catalog.json`. Verifique também os critérios sem rota detectada. `check-equivalence` pede comparação de condição, risco, revisão e efeito antes de dispensar um caso duplicado. `rerun` indica prova estrutural sem execução atual bem-sucedida. Um vínculo declarado não recebe crédito.

## Confirmar a entrega da medição

Antes de decidir, registre no plano a regra vigente, a entrada, o alvo, o
instante e as identificações da entrega relatada e do controle disponível.
Confira o manifesto e a implantação efetiva com uma fonte autorizada.
Compare produto, versão, perfil, dados e configuração. O decisor não conhece
a identidade da entrega. Nomes de build diferentes não bastam para distingui-las.

- **Identidade incerta.** Pergunte qual entrega foi medida e qual está
  homologada como controle. Mantenha pendente a emissão afetada e avance
  nas comparações independentes.
- **Mesma entrega e condições.** Inclua a medição aplicável nos fatos com
  o tipo original. Uma resposta que contradiz a regra exige investigação.
  Não omita a observação, troque o esperado ou escolha a tentativa que passou.
- **Condições diferentes na mesma entrega.** Separe as entradas e estados
  iniciais. Determine a regra de cada condição antes de comparar resultados.
- **Controle distinto confirmado.** Mantenha os fatos de cada entrega em
  arquivos separados e vinculados no plano. Preserve o relato original e a
  investigação em aberto. Não marque uma fonte como obsoleta por pertencer
  a outra entrega. Prepare a prova preventiva no controle autorizado quando
  a regra for aplicável. Não transporte a observação da versão relatada para
  os fatos do controle.

No gerador, após a decisão `automate`, use um projeto com manifesto e
`reviewed`. A prévia local `project preview` prepara a operação sem consultar
o produto. Encaminhe somente `probe` ao executor autorizado para a captura.
Obtenha o aceite independente sem revelar a proposta nem a medição.
`project generate` confere o aceite e o lote. Investigue uma captura que
contradiz a regra. Bloqueie a prova se faltar evidência técnica. Esclareça
uma divergência de aceite. Só a concordância permite emitir o rascunho.
Na autoria direta, registre a mesma separação e confira o efeito na revisão
e na execução. Não atribua ao gerador verificações que ele não executou.

Por exemplo, a política autoriza a retirada por três dias. O relato informa
quatro dias. Se o responsável confirmar um controle distinto com a mesma
política, a prova preventiva pode conferir três dias nesse controle.
A aprovação ali não resolve o incidente nem demonstra que a prova o detecta
na entrega relatada. Para isso, a comparação precisa ser executada nessa
entrega com autorização e evidência próprias.

## Planejamento independente

Congele fontes, orçamento e escopo permitido. A e B recebem o mesmo recorte em contextos separados. A lista operações, precondições e efeitos. B procura contraexemplos e refaz cálculos antes de conhecer a lista ou o cálculo de A. O coordenador controla o diário completo. Não compartilhe o diário antes de recolher as duas respostas. Não há garantia de identidade entre agentes apenas por declarar nomes diferentes.

1. A concilia efeitos por condição, camada e revisão. Registre um erro plausível por comparação. Faça a distinção entre regra aprovada, inferência, implementação e medição. Fórmulas precisam de unidades, exceções e verificação independente.
2. B contesta omissões e expectativas sem autoridade. Se uma dúvida impedir parte do plano, registre o próximo responsável e prossiga no restante. Não suprima o critério bloqueado de um escopo obrigatório.
3. C escreve na suíte, executa em contexto limpo e preserva cada tentativa. D revisa o resultado contra a regra e os rastros da mesma execução. Uma falha de preparação não demonstra regressão. Limite o retrabalho a duas devoluções por etapa e item e ao orçamento total. Uma nova decisão de negócio recoloca os dependentes em revisão.
4. Antes de executar, preserve fora da suíte o plano independente do [gate](automacao.md#conferir-o-plano-anterior-à-geração), o aceite e a identificação do controle. O plano de cenários, o de auditoria e o do gate têm finalidades diferentes.

### Quando a revisão troca os dados do caso

Antes de aprovar uma troca, confira se as mesmas condições continuam sendo
exercitadas. Por exemplo, buscar “Casa” entre “Casa” e “Casarão” pode provar
que a busca inclui ao mesmo tempo uma correspondência exata e uma parcial.
Buscar “asa” devolve as mesmas duas linhas e testa um trecho interno, mas
perde a correspondência exata. Se os dois efeitos importarem, preserve as
duas entradas. Identifique cada obrigação com um efeito próprio no plano.
Uma etapa que possa falhar antes do efeito decisivo também merece revisão.

Na resposta de `automation api workflow`, o campo opcional
`plan.conditionChanges` aponta diferenças no texto de `condition`.
Na primeira inclusão de um caso, `differentCandidateIds` identifica as
propostas cujo texto difere do consolidado. Em uma revisão posterior,
`previousPlanEvent` aponta o plano imediatamente anterior. Use `caseId`
e `planEvent` para localizar o caso e o novo texto em `history`.
Para localizar a versão anterior, abra o evento de reconciliação indicado
e procure o mesmo caso em `cases`. Para a proposta inicial, procure o ID
em `candidates` nas análises liberadas.
O histórico preserva a indicação mesmo após aprovação. Uma reformulação
equivalente também pode aparecer. Cabe ao revisor decidir se a condição foi
preservada. O aviso não aprova, bloqueia ou modifica o próximo passo.

A comparação considera apenas o texto registrado no diário. Se a entrada
mudar apenas na spec ou no arquivo de dados, confira o diff da suíte e
as chamadas efetivas. A ausência de aviso não certifica equivalência.

### Seleção por risco

| Situação | Comparação que pode mudar a decisão |
| --- | --- |
| Escrita aceita ou recusada | Conferir o estado inicial, a ação, o resultado e uma leitura nova da mesma entidade. Na recusa conferir o que deve permanecer intacto. |
| Tipo, campo obrigatório, classe ou limite | Usar uma variação discriminante por vez. Conferir código e efeito previstos. Evitar exigir formato não contratado. |
| Valor derivado, data, taxa ou exceção | Calcular com regra independente e instante fixo. Usar vizinhos da mudança de ramo e soma inversa quando cabível. |
| Listas e paginação | Preparar chaves conhecidas, empate, linha fora do filtro e última página. Verificar identidade, ordem contratada, cardinalidade e conservação. |
| Repetição ou concorrência | Se o contrato garantir, verificar efeito único ou invariante final. Não escolher arbitrariamente o vencedor. |
| Integração assíncrona | Aguardar evento correlacionado ou estado terminal com limite. Distinguir serviço indisponível de prazo funcional vencido. |

Sem OpenAPI, use documentação, rotas autorizadas, exemplos e histórico. Para RPC, GraphQL ou contratos customizados, delimite operação e transporte manualmente se o inventário não conseguir separá-los. Verifique erros de domínio mesmo com HTTP 200. Para serviços sem HTTP, exigir um cliente autorizado apropriado e declarar a limitação do perfil atual. Uma divergência comprovada abre investigação. Não ajuste a expectativa à implementação.

## Autoria e dados

Use o [gerador](automacao-projeto.md) para o que ele representa integralmente. Para sequências, IDs dinâmicos e filas, C escreve TypeScript com Playwright HTTP, o [guia de autoria](automacao-api-autoria.md) e os [padrões](automacao-padroes.md). `--with-data` instala o núcleo API 1.4.1, com funções de preparação, observação e recuperação em `tools/core/api-data-index.ts` e captura da fase `runner`. Sem `--with-data`, a criação instala a versão inicial. Para atualizar uma suíte API existente, use [prévia, ensaio e promoção](automacao-atualizar.md#prévia-ensaio-e-promoção) com `--version 1.4.1`.

O adaptador do projeto em `tools/custom/` conhece os recursos reais. Registre perfil em `tools/config/` e diário fora da suíte descartável, com reserva compartilhada por ambiente. Não inclua credenciais nos relatórios. A conexão não concede permissão para alterar a base. Sem rotina revista e propriedade inequívoca, não faça a escrita. Continue os casos permitidos.

## Decidir sobre a prova

Execute as verificações de padrões, tipos e [auditoria](automacao-auditoria.md). Confira o destino exato, o valor comparado, a revisão e o resultado terminal. Use [Doctor e Forensics](automacao-diagnostico.md) com provas suportadas. Sem contraste, declare eficácia pendente. Os papéis do diário não concedem crédito no mapa nem autenticam os revisores.

```powershell
qa --root C:/qa automation api gate catalogo.json escopo.json --plan plano-original.json --cleanup limpeza.json
qa --root C:/qa automation api metrics amostra.json
```

No plano anterior à geração (`planned`) e no escopo de entrega (`required`), declare o mesmo `dataMode` por critério. Use `write` quando a jornada cria ou altera massa, inclusive durante a preparação. Marque `read` apenas para jornadas inteiramente de leitura. Em escopo misto, mantenha todas as tentativas e forneça recibos apenas para as escritas. O gate genérico recusa o escopo marcado com escrita. Omissão ou mudança de modo em relação ao plano quebra a conciliação. Para arquivos antigos sem classificação, o gate genérico segue sem prova de limpeza e o gate de API exige comprovantes de todas as tentativas. Exija o plano original na decisão externa, pois a CLI não sabe inferir escritas de uma suíte arbitrária.

Quando uma tentativa mede dois critérios, registre os dois vínculos com o mesmo caso, chave de tentativa, caminho e hash do recibo. O campo `checked` conta tentativas distintas e `bindings` conta os respectivos vínculos. Uma nova repetição ou nova tentativa de execução exige outro comprovante.

O gate de API destina-se a uma entrega com escrita, revisão de contraste, controle fixado e uma reserva independente por tentativa obrigatória. Usa o catálogo original antes de incorporar tentativas. O índice de limpeza revisado contém `schema: 1`, `delivery`, `mission`, `suite`, `target`, `reviewer` e `links`. Cada item contém `criterion`, `revision`, `binding`, `testRevision`, `run` exato do escopo, `caseId` e `attempt` do diário de dados (`identity.case` e `identity.attempt` do recibo, e não o caso do [diário da missão](automacao-api-fluxo.md#ficha-de-autoria-para-c)), `receipt` relativo à raiz e `sha256` do arquivo UTF-8 revisado. Antes da primeira criação, calcule `identity.attempt` com `dataAttemptKey({ delivery: tokenDaEntrega, testRevision, caseId, run: JSON.stringify([nomeDaExecucao, repeatEachIndex, retry]) })` de `tools/core/api-data-index.ts`. Use o token da entrega fornecido por `automation identity entrega.json`, a mesma revisão e o mesmo nome de execução do runner. Reserve um nome novo por execução. O gate recalcula essa chave. O revisor ainda deve verificar origem dos arquivos, exclusividade dos nomes e independência do observador. Usar a identidade exata da entrega em todas as etapas. O hash não comprova quem revisou.

Depois do gate, rode o [parecer de promoção](automacao.md#parecer-de-promoção-em-observação). Ele só observa e não altera este gate.

A decisão requer `passed: true`, controle fixado, plano conferido e recibos finais observados para todas as tentativas. Saída de processo bem-sucedida não basta. Um índice ausente ou inválido interrompe a decisão. Uma prova direta ainda não representável no contrato de contraste permanece em revisão e não autoriza promoção automática. Para leituras sem escrita preserve o gate padrão sem inventar recibo. Registre no mapa uma alteração somente após revisão dos vínculos e da entrega. Resultado funcional, cobertura e restauração continuam separados.

## Revisar as comparações auxiliares

Considere uma regra de créditos que só estabelece o que fazer em caso de empate. Na conversão, se o resultado terminar em meia unidade, o valor sobe para a próxima unidade inteira. Não há regra geral para as demais frações.

| Condição observável | O que a fonte permite afirmar | Decisão |
| --- | --- | --- |
| A fórmula aprovada produz 12,5 créditos | Esperado 13 pela regra de empate | Automatizar esse efeito com a conta independente |
| A mesma fórmula produz 12,2 créditos | A regra de empate não define o inteiro final | Esclarecer a política geral e preservar comparações independentes |
| O auxiliar de preparação exige 12 para aceitar uma massa de 12,2 | O auxiliar está impondo uma regra adicional antes do teste | Substituir a massa por uma condição inequívoca e registrar a lacuna |

O revisor deve conseguir apontar a fonte de cada condição que pode deixar o teste vermelho. Verifique as comparações dentro dos auxiliares, inclusive validações de objetos inteiros, posições, mensagens e tipos opcionais. Uma igualdade estrita com uma resposta obtida da implementação pode falhar diante de uma alternativa válida. Quando existir uma regra de conjunto ou uma faixa, compare com essa regra. Se o contrato definir um literal, preserve a igualdade exata.

Se a primeira comparação de status falhar, registre o motivo da interrupção. O corpo presente no trace não prova que a asserção seguinte foi alcançada. Ao medir um contraste, mostre separadamente o defeito funcional reconhecido e os campos que o código efetivamente comparou.

## Escolher dados que distinguem as regras

Antes da autoria, B descreve um comportamento incorreto plausível e calcula o que ele devolveria no exemplo de A. Se as duas previsões forem iguais, procure uma condição permitida em que elas divirjam. D confere se a prova usa essa condição e alcança o valor que decide o caso.

Para uma busca por trecho, prepare os nomes “Sol”, “Sol Nascente” e “Lua”.
Consultar “Sol” deve devolver exatamente as duas primeiras identidades quando
a regra exige todos os nomes que contêm o termo. Isso distingue a seleção
correta de uma parada na coincidência exata e de um filtro ignorado.
Se houver também um filtro de categoria, varie uma categoria por vez e
inclua na coleção um nome que combina com o termo, mas pertence à outra
categoria. Confira o conjunto exigido e só cobre a ordem se houver garantia.

| Efeito | Exemplo insuficiente | Condição que separa as previsões |
| --- | --- | --- |
| Somar unidades separadas por depósito | Dois depósitos com um item cada também passam se a API contar depósitos | Com dois e cinco itens, conferir sete em vez de dois |
| Ordenar por data | A fonte já entrega os itens em ordem cronológica | Usar itens criados em ordem diferente das datas e comparar a sequência de IDs |
| Ignorar separadores nos códigos | Procurar um trecho que não contém o separador | Consultar o código completo sem o separador e exigir a identidade prevista pela regra |

Quando todos os exemplos disponíveis têm o mesmo total, uma resposta constante pode passar por coincidência. Confira o que é possível e registre a variação pendente no plano. Só crie massa se houver rotina autorizada e restauração verificável. Um contraexemplo mental orienta a escolha do dado. A evidência de detecção ainda depende de execução e revisão.

## O que dispara cada efeito e quando ele fica visível?

Para uma alteração, determine o que o contrato considera um evento. Pode ser
cada pedido aceito, apenas a mudança efetiva do valor ou o primeiro uso de
uma chave de repetição. Confira a regra aplicável a cada efeito antes de
escolher a comparação. Uma regra sobre o reenvio de um comando identificado
não se estende automaticamente a um novo pedido com o mesmo conteúdo.

Se houver dúvida sobre o efeito de repetir um valor, use dados e ações
autorizados para provar primeiro uma mudança de valor inequívoca, quando
possível. Na repetição autorizada, confirme o que vale em todas as
interpretações e pergunte apenas pelo efeito em dúvida. Se houver regra
expressa para repetir o valor, verifique a consequência definida, inclusive
a ausência de efeito quando garantida.

O prazo também é de cada efeito. Por exemplo, uma alteração pode aparecer
no cadastro imediatamente e gerar um comprovante depois. Se o comprovante
for obrigatório, preserve a verificação. Use o sinal de conclusão ou o prazo
estabelecido para ele. Se faltar o momento de decisão, pergunte quando
a ausência vira falha. Continue verificando cada efeito que já tem momento
definido. Uma leitura intermediária não estabelece um prazo. O horário de
uma execução antiga também não. Reveja também as comparações nos auxiliares.

A permissão da missão e o resultado do produto respondem a perguntas
diferentes. A missão define quais ações de teste podem ser enviadas. O
contrato define se a aplicação deve aceitar ou recusar cada uma. Quando
a missão autoriza o cenário negativo, confira a recusa prevista e os efeitos
que a regra manda preservar. Se proíbe a chamada, deixe-a fora da execução.
Se a permissão estiver em aberto, bloqueie essa etapa e esclareça o escopo.
Um roteiro antigo não concede permissão.

## Conferir os parâmetros

Uma documentação pode dizer “filtrar por unidade de origem” e definir
`warehouseId` na consulta de `GET /lotes`. Copie o nome técnico, a posição
e o tipo da revisão vigente. Confira o valor enviado após a serialização
do cliente. Uma resposta 200 não prova que a API aplicou a condição.

1. Use dois lotes sintéticos conhecidos, L1 na unidade A e L2 na B.
2. Sem a condição, confirme os dois IDs no conjunto completo. Com
   `?warehouseId=A`, confirme somente L1. Use a ordem apenas quando garantida.
3. Se a segunda chamada devolver ambos, confira o rastro. A chave `unidade`
   no lugar de `warehouseId` exige corrigir a chamada. Se o contrato só
   descrever a intenção, peça o nome e a posição do campo. Com chamada e
   massa confirmadas, preserve a divergência para investigação.

Quando a regra envolver arredondamento, procure exemplos dos dois lados
do corte e no empate. Compare o resultado total com a alternativa de
arredondar cada parcela. Em um rateio com arredondamento de meio para cima,
três parcelas de 0,4 centavo somam 1 centavo se arredondadas no fim e zero
se arredondadas separadamente. Três de 0,6 somam 2 no fim e 3 por parcela.
Use esse raciocínio somente quando a fonte definir o momento e o modo de
arredondamento e a massa permitir distinguir os valores.
