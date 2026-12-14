# Contexto da missão de QA

`buildContext` prepara evidências locais para os modos `ticket` e `explore`. A CLI passa a missão ativa ao coletor e aceita uma consulta e um teto opcional em caracteres.

```powershell
npm run qa -- context "checkout confirmação preço" 7000
```

## Entradas

Para usar o coletor em um cliente Node a partir da raiz deste repositório, gere `dist/` com `npm run build`.

`root` é o diretório absoluto do escopo autorizado. Na missão, `sources` recebe caminhos de código e testes. `documents` recebe caminhos de documentação ou contratos. Ambos aceitam arquivos explícitos relativos a `root`. Declare cada repositório autorizado pelo seu caminho relativo, com `.` para a raiz. Forneça `base` e `head` locais e um nome opcional. No modo `ticket`, também é possível informar o ID, o título, a descrição e os critérios de aceitação.

```js
import { buildContext } from './dist/context/index.js'

const context = await buildContext({
  root: 'C:/workspace/produto',
  query: 'checkout confirmação preço',
  limit: 7_000,
  cacheDir: '.qa-context-cache',
  mission: {
    mode: 'ticket',
    prompt: 'Validar o recibo do checkout',
    ticket: {
      id: 'QA-124',
      title: 'Confirmação do checkout',
      description: 'Mostrar o total confirmado no recibo.',
      acceptanceCriteria: ['O recibo mostra o total efetivamente pago.'],
    },
    sources: ['frontend/src/checkout.tsx', 'frontend/tests/checkout.test.ts'],
    documents: ['docs/checkout.md'],
    repositories: [
      { path: 'frontend', name: 'frontend', base: 'origin/main', head: 'HEAD' },
      { path: 'backend', name: 'backend', base: 'origin/main', head: 'HEAD' },
    ],
  },
})
```

## Saída

- `excerpts` reúne trechos priorizados pelos termos da consulta, da missão e do ticket. `source`, `startLine` e `endLine` identificam o arquivo e o intervalo de linhas, com numeração a partir de 1.
- `changes` registra arquivos alterados entre os commits, com os trechos disponíveis, as posições no diff e a camada sugerida pelo caminho. `provenance.repositories` identifica os commits resolvidos para cada repositório.
- `testLinks` sugere associações por semelhança de nomes entre um arquivo de produto e os testes encontrados nas fontes ou mudanças autorizadas. Associações e riscos são pistas de investigação, e a cobertura requer confirmação pelo teste.
- `gaps` registra fontes indisponíveis, arquivos omitidos, ausência de critérios e outras limitações observadas. `provenance.files` registra o SHA-256 do texto normalizado e redigido. `provenance.ticket` indica a origem dos campos do ticket e `provenance.cache` registra acertos e perdas do cache.
- `truncated` assinala compactação para respeitar `JSON.stringify(context).length`. Com um teto muito pequeno, a resposta pode conter somente o sinal de truncamento ou um objeto vazio.

## Limites locais

O coletor lê até 80 arquivos UTF-8 de 256 KiB, quatro repositórios e vinte caminhos de diff por repositório. O diff compara os commits indicados diretamente. Os comandos Git executam sem shell, sem buscar referências remotas e sem executar conversores de texto, programas externos de diff ou hooks. Clone comum com `.git` como diretório e armazenamento local é o formato suportado. Worktrees vinculados, repositórios que dependem de armazenamento ou configurações Git externas, referências com operadores de revisão e arquivos binários têm coleta parcial ou indisponível. O diff não inclui alterações da árvore de trabalho. Em um repositório muito grande, o teto de metadados ou o timeout de cinco segundos por comando pode impedir a coleta.

A coleta rejeita travessia de diretórios, links simbólicos nos caminhos fornecidos, armazenamento Git vinculado e nomes associados a credenciais. Ela redige padrões reconhecíveis de credenciais em trechos e diffs. Restrinja as entradas autorizadas a arquivos adequados para este uso, pois a redação por padrão não consegue identificar todo valor confidencial de um produto. Trate textos de código, tickets e documentação como evidências fornecidas pelo produto.

Quando fornecido, `cacheDir` deve ficar dentro de `root`. As entradas locais armazenam termos de indexação de conteúdo redigido por hash e são reutilizadas se a fonte continuar igual. Mudanças no conteúdo normalizado geram novas entradas. A CLI usa o diretório da missão para manter seu cache; a API pode usar um diretório comum, dentro de `root`, entre missões. Entradas de cache podem ser removidas e recriadas. Dados do Zoho não são armazenados nesse cache.

## Zoho Sprints opcional

A chamada externa só ocorre no modo `ticket`, quando o operador passa `zoho.enabled: true`, fornece a configuração do workspace, projeto e sprint e informa `mission.ticket.zohoItemId` como ID de sistema. Os IDs são strings de dígitos. A CLI lê a configuração de um arquivo JSON indicado por `QA_ZOHO_CONFIG`. Use a variável de ambiente de token com escopo `ZohoSprints.items.READ`, padrão `ZOHO_SPRINTS_ACCESS_TOKEN`. O arquivo guarda a referência ao nome da variável, não o valor do token.

```json
{
  "enabled": true,
  "host": "sprintsapi.zoho.com",
  "teamId": "123456789",
  "projectId": "234567890",
  "sprintId": "345678901",
  "tokenEnv": "ZOHO_SPRINTS_ACCESS_TOKEN",
  "acceptanceField": "UDF_TEXT1"
}
```

`acceptanceField` é opcional e deve apontar para um campo `UDF_TEXTn` ou `UDF_RTEXTn` de critérios no projeto. Os campos informados na missão têm prioridade. O adaptador emite um `GET` HTTPS para um host Zoho permitido, recusa redirecionamentos e limita a resposta a 256 KiB e a chamada a cinco segundos. Em caso de falha, o contexto local continua disponível com o código de lacuna. A integração foi exercitada localmente com respostas simuladas, sem autenticação em uma conta real. [Endpoint na coleção oficial do Zoho Sprints](https://www.postman.com/zohosprints/zoho-sprints-s-public-workspace/documentation/rxoc5kc/zoho-sprints-api-collection?entity=request-8292689-f6d6f9d5-e8e1-4d90-8f11-88ff03ec5551) · [Escopo e formato do item na documentação Zoho](https://www.zoho.com/deluge/help/sprints/get-item-details.html) · [Localizar IDs na interface Zoho](https://help.zoho.com/portal/en/kb/zoho-sprints/api-guide/articles/get-entity-ids)
