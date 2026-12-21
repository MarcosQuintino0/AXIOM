# Conhecimento local por produto

Um manual prevê 5% de comissão e o teste de uma venda registrou 4%. Para saber
se há um defeito, o QA precisa recuperar as duas referências, conferir a versão
e perguntar quais condições se aplicam à venda. A base sinaliza essa divergência
sem escolher a regra vencedora.

## Consultar pela linha de comando

Se já tiver um plano e uma memória local autorizada, consulte [pistas por caminho](../continuidade-investigacao.md) em leitura. Essa consulta usa uma concessão própria para a memória e não depende da coleção abaixo.

No checkout de desenvolvimento, crie uma pasta de QA privada, por exemplo
`../qa-sales`. Guarde nela o escopo em `scope.json` e o lote de exemplo
abaixo em `sales.json`. Use PowerShell 7.4 ou superior ou um shell UTF-8.

```json
{
  "organization": "north",
  "product": "sales",
  "version": "2.1",
  "asOf": "2026-04-02",
  "sources": ["manual", "lab"],
  "blind": false
}
```

```sh
npm run --silent knowledge -- sync ../qa-sales scope.json sales.json
npm run --silent knowledge -- query ../qa-sales scope.json "commission" --limit 4 --max-chars 3500
npm run --silent knowledge -- query ../qa-sales scope.json "commission" --mode lexical
npm run --silent knowledge -- view ../qa-sales scope.json
npm run --silent knowledge -- history ../qa-sales scope.json
npm run --silent knowledge -- map ../qa-sales scope.json > ../qa-sales/sales.html
```

O primeiro comando atualiza as fontes no banco. As consultas leem o último
estado aplicável. O histórico devolve as revisões permitidas na data escolhida.
A [consulta híbrida](consulta-hibrida.md) limita o campo `context`, que contém
as referências recuperadas. Examine os diagnósticos antes de enviá-lo ao agente.
O [mapa do produto](mapa-produto.md) contém toda a visão autorizada.
Guarde a saída apenas na área de QA. Consulte o [parecer independente](parecer-conhecimento.md)
para registrar uma confirmação ou refutação. A relação `referencedBy` indica
uma citação, inclusive quando o parecer rejeita a hipótese inicial.

## Escopo da missão

Use uma pasta de QA existente, privada e separada dos repositórios do produto.
Cada par de organização e produto tem um banco SQLite próprio nessa pasta, em
`.qa/knowledge/<hash>.sqlite`. A versão é uma etiqueta exata dentro do banco.
A leitura de uma versão desconhecida retorna uma visão vazia, com revisão zero.

O chamador define o escopo a partir da autorização da missão. Um documento,
um chamado e o conteúdo de uma exportação nunca concedem autorização. Em
avaliações cegas, mantenha a integração desligada. Todas as operações recusam
`blind: true` e a ausência do campo, inclusive a leitura de uma exportação.

```ts
const scope = parseScope({
  organization: 'north',
  product: 'sales',
  version: '2.1',
  asOf: '2026-04-02',
  sources: ['manual', 'lab'],
  blind: false,
})
const batch = readKnowledgeExport(qaRoot, scope, 'exports/sales-2.1.json')
const saved = ingestKnowledge(qaRoot, scope, batch)
const view = readKnowledge(qaRoot, scope)
const history = knowledgeHistory(qaRoot, scope)
```

As funções síncronas e os tipos ficam na [API de conhecimento](../../src/context/knowledge/index.ts).
A lista de fontes é obrigatória. Uma lista vazia não libera nenhum item.
Identificadores têm até 100 caracteres, começam por letra ou número e aceitam
também ponto, sublinhado, dois-pontos e hífen. Maiúsculas e minúsculas importam.

## Preparar uma exportação

Escolha explicitamente o arquivo do produto e da organização corretos. Cada arquivo identifica
a organização, o produto e a versão. Uma divergência com o escopo impede a
importação, inclusive se o arquivo só contiver remoções. Confira a procedência
antes de aceitar esses identificadores. Use um JSON UTF-8 de até 4 MiB, em caminho relativo à pasta de QA,
fora de `.qa`, sem links. Prepare só trechos autorizados e já higienizados.
O filtro de conteúdo do projeto é uma verificação adicional e não garante a
remoção de dados pessoais.

```json
{
  "organization": "north",
  "product": "sales",
  "version": "2.1",
  "items": [
    {
      "id": "commission-rate",
      "source": "manual",
      "kind": "rule",
      "origin": "commissions.md",
      "line": 14,
      "version": "2.1",
      "validFrom": "2026-04-01",
      "text": "Standard sales pay 5% commission.",
      "claim": { "key": "standard.commission", "value": "5%" }
    },
    {
      "id": "sale-01",
      "source": "lab",
      "kind": "evidence",
      "origin": "sales-run.json",
      "line": 9,
      "version": "2.1",
      "text": "The commission was 4% on a standard sale.",
      "claim": { "key": "standard.commission", "value": "4%" }
    }
  ]
}
```

- Use `document`, `rule`, `release`, `ticket`, `commit`, `code`, `test` ou
  `evidence` conforme a origem. A linha começa em 1. O texto aceita até
  32.000 unidades UTF-16. A origem serve para citação e nunca é aberta pelo núcleo.
- Declare em `derivedFrom` todos os IDs dos itens usados para elaborar uma
  síntese ou inferência. Devem estar na mesma versão e ter acesso permitido.
  Um exemplo seria `"derivedFrom": ["commission-rate", "sale-01"]`.
  Uma observação independente preserva sua própria procedência.
- Informe datas de vigência opcionais em `validFrom` e `validTo` no formato
  `AAAA-MM-DD`, com ambas as pontas incluídas. A data `asOf` indica quando
  a revisão foi registrada ou para qual dia consultá-la.
- `claim` é opcional. Valores distintos na mesma chave explícita entre itens
  visíveis aparecem em `conflicts`. Cada chave deve representar uma condição
  comparável, inclusive unidade e categoria quando relevantes.

## Sincronizar com segurança

**Envie o conteúdo completo de cada fonte atualizada para aquela versão.**
Se a coleta estiver parcial, declare a fonte indisponível. O núcleo não consegue
distinguir uma exportação truncada, porém válida, de uma edição intencional.
Escolha IDs de fonte pequenos o suficiente para atualizar cada unidade inteira.

| Ocorrência | Lote | Resultado |
| --- | --- | --- |
| Uma fonte ficou fora da coleta | Omita a fonte | Preserva seu estado anterior |
| Mesma informação em outra ordem | Reenvie os itens completos | Mantém a revisão e reaproveita os registros |
| Falha temporária na coleta | `{"items":[],"unavailable":["manual"]}` | Sinaliza defasagem com `stale` na fonte e em todos os derivados |
| Material removido nesta versão | `{"items":[],"removed":["manual"]}` | Retira os itens atuais e os derivados, preservando as revisões anteriores |
| Missão com menos permissões | Reduza `scope.sources` | Oculta as fontes e seus derivados nesta leitura, inclusive no histórico |
| Acesso revogado para o produto | `{"items":[],"revoked":["manual"]}` | Retira a fonte e seus derivados de todas as revisões e versões desse produto e bloqueia nova importação da fonte |

A mudança de um item invalida seus derivados diretos e indiretos. Recalcule-os
antes de reenviar suas fontes completas. Uma sincronização explícita pode
restabelecer uma fonte removida ou indisponível. **A revogação é permanente
nesta base.** Para aplicá-la, use uma operação separada, com autorização
explícita para a fonte, confirme `revoked` nas lacunas e retire a fonte das
permissões futuras. Descarte as cópias e os índices anteriores à revogação.
Nenhum arquivo exportado, resposta já entregue ou backup externo é modificado.

Cada lote é transacional. Um erro em qualquer item cancela todas as alterações
do lote, inclusive uma revogação combinada com uma edição inválida. Corrija a
entrada antes de repetir. Não retroceda a data de sincronização de uma versão.
A base admite até 10.000 itens por revisão e exige IDs únicos, exceto cópias
idênticas. Uma dependência ausente ou cíclica impede a atualização.

## Conferir o resultado

Confira a revisão, as lacunas em `gaps`, a origem e a vigência antes de concluir.
Uma lacuna pode indicar ausência de fonte, remoção, indisponibilidade, revogação,
vigência insuficiente ou dependência inacessível. A [consulta híbrida](consulta-hibrida.md)
descarta itens defasados. Releia a visão sempre que o acesso mudar.

`readKnowledge` seleciona a última revisão até o dia solicitado e verifica a
vigência naquele dia. `knowledgeHistory` avalia cada revisão na data de registro.
As duas operações respeitam as permissões atuais e as revogações do produto.
O resumo SHA-256 vincula o texto à procedência e aos demais campos do registro.
Ele ajuda a detectar alterações acidentais. O banco local precisa de controle
de acesso na pasta e não oferece autenticação de usuários nem criptografia.

Os [testes de persistência e isolamento](../../tests/unit/knowledge-snapshots.test.ts)
usam exclusivamente dados sintéticos e pastas temporárias.

```sh
node --import tsx --test tests/unit/knowledge-snapshots.test.ts
```

## Ensaiar a recuperação de uma cópia

O ensaio opcional compara uma cópia privada da base com o estado atual, sem
substituir dados. O comando abre os dois bancos para leitura. Ele não recupera
diários nem usa índices ou planos para conceder crédito. A comparação não
comprova aprovação ou cobertura. A [decisão 0012](../arquitetura/decisoes/0012-ensaio-recuperacao.md)
registra os limites.

1. Fora de avaliações cegas, obtenha autorização explícita para acessar as duas
   pastas privadas, a de QA atual e a da cópia. O operador confere as permissões e
   a origem do manifesto. A ferramenta verifica as declarações recebidas.
2. Faça a cópia com a base parada, sem sincronização, índice ou outro processo
   aberto. Copie somente o banco autorizado para o mesmo caminho relativo
   `.qa/knowledge/<hash>.sqlite` em uma raiz privada separada. Mantenha as duas
   raízes fora dos repositórios de produto e uma fora da outra. Não copie
   concessões, catálogos ou sessões. Registre na mesma hora o SHA-256 do banco
   em um manifesto guardado separadamente. Mantenha os arquivos em repouso
   até encerrar a conferência. Use o caminho absoluto nativo da raiz da cópia.
3. Use bancos no modo de diário de reversão, sem arquivos `-journal`, `-wal`
   ou `-shm` adjacentes. O modo WAL é recusado mesmo sem arquivos auxiliares. Mantenha na pasta atual o `scope.json` com a concessão de
   hoje. Ele vale para os dois lados, e a cópia nunca fornece permissões.
4. Crie o pedido na pasta de QA atual, fora de `.qa`, com exatamente os campos
   abaixo. Use o caminho absoluto da pasta copiada e o resumo do manifesto em
   minúsculas. Nunca calcule o resumo a partir da própria cópia no momento do
   ensaio.

```json
{
  "authorized": true,
  "blind": false,
  "copyRoot": "D:\\qa-copias\\sales-2026-12-01",
  "sha256": "SUBSTITUA_PELO_RESUMO_DO_MANIFESTO"
}
```

```sh
npm run --silent knowledge -- rehearse ../qa-sales scope.json rehearsal.json
```

```json
{
  "rehearsal": true,
  "copyRevision": 3,
  "currentRevision": 4,
  "matched": [{ "id": "commission-rate", "digest": "..." }],
  "currentOnly": 1,
  "copyOnly": 0
}
```

As revisões são as últimas efetivas em `scope.asOf` em cada lado, e os dois
precisam ter uma. `matched` lista os itens autorizados e atuais com o mesmo ID
e o mesmo resumo nos dois bancos. As contagens indicam os demais itens
autorizados e atuais de cada lado. Um item alterado conta nos dois. Revogações
dos dois bancos, a concessão e a vigência de hoje e as dependências de origem
valem para ambos, de modo que itens revogados ou fora da concessão não aparecem
em nenhum campo. Guarde a saída apenas na área de QA.

A ferramenta lê a cópia inteira duas vezes para conferir o resumo e verifica
a estrutura SQLite da cópia. No banco atual, verifica a identidade, o cabeçalho
e os registros consultados. Programe uma janela sem escritas nos dois bancos.

Qualquer recusa devolve uma mensagem genérica, sem caminho nem motivo
detalhado. O ensaio recusa o mesmo banco ou um nome alternativo para ele, a
falta de algum dos bancos, diário pendente, identidade ou versão divergente,
banco corrompido ou incompleto, resumo diferente do informado e campos
inválidos ou extras. Versões anteriores do QA Intelligence não conhecem o
comando. Não abra a cópia com leitores antigos ou ferramentas SQLite genéricas,
porque eles não aplicam as revogações atuais e podem gravar no diário.

Para recuperar o estado atual, prefira reconstruí-lo com sincronizações
completas a partir de fontes autorizadas e depois repita o ensaio. Uma cópia
com diário pendente pode estar incompleta. Descarte-a e faça outra, sem
recuperá-la no local. Se a recuperação do banco atual for interrompida, ele
pode ficar com diário pendente e o ensaio falha. Siga a recuperação com
concessão própria descrita na [decisão 0010](../arquitetura/decisoes/0010-indice-criterios.md)
antes de tentar de novo.

Uma cópia anterior a uma revogação continua sujeita ao descarte, mesmo que o
ensaio oculte as referências afetadas e mesmo que a revogação só seja
percebida depois. O ensaio não dá permissão para reutilizá-la. O resumo
confirma a correspondência com o manifesto, mas não protege contra quem
controla os dois. O ensaio compara uma única versão e data por execução e
não reconstrói o histórico.
