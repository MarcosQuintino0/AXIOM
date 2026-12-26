# Conhecer um produto com fontes locais

Para começar sem catálogo, consulte [a primeira leitura do Acervo](acervo.md).
O processo a seguir também atende coleções que já existem.

Use [qa-onboarding](../../skills/qa-onboarding/SKILL.md) para preparar uma
coleção. Os comandos usam a [base por produto](conhecimento-produtos.md).
O catálogo compartilhado identifica o script como `knowledge:local`, equivalente
a `npm run knowledge`. O comando de sessão `qa knowledge` tem outro contrato.
O fluxo continua disponível para lotes JSON preparados à mão. O piloto
também aceita arquivos de texto revisados, sem exigir um JSON por trecho.

Para estender a própria AXIOM com uma nova capacidade, comece pelo
[guia modular](modulos/README.md) e pelo [roteiro de extensão](extensao.md),
ligados à skill [qa-desenvolver](../../engineering-skills/qa-desenvolver/SKILL.md).

Antes de cadastrar fontes, confira os [limites de informação](limites-informacao.md).
Mantenha documentos restritos fora da coleção e do índice funcional.

## Primeiro exercício

Crie uma pasta privada de QA separada dos repositórios dos produtos.
Neste exemplo, ela se chama `../qa-sales`. Guarde nela três arquivos UTF-8.
Nenhum caminho abaixo aponta para um produto real.

Em `scope.json` declare as permissões da missão.

```json
{
  "organization": "north",
  "product": "sales",
  "version": "2",
  "asOf": "2026-12-14",
  "sources": ["manual"],
  "blind": false
}
```

Em `catalog.json` associe identificadores estáveis à entrega e à revisão
de cada componente. O nome é apenas para exibição. Cada combinação de
organização, produto e versão deve aparecer uma única vez.

```json
{
  "products": [
    {
      "organization": "north",
      "product": "sales",
      "name": "Vendas",
      "version": "2",
      "sources": [
        {
          "id": "manual",
          "component": "billing",
          "revision": "r3",
          "kind": "rule",
          "path": "inputs/sales/manual.md",
          "validFrom": "2026-10-01"
        }
      ]
    }
  ]
}
```

Em `inputs/sales/manual.md` use uma regra por linha.

```text
O cancelamento após o fechamento compensa a comissão no período seguinte.
@claim comissao.padrao = 5%
```

No checkout da AXIOM, após `npm ci`, execute em PowerShell 7.

```powershell
npm run --silent knowledge -- inventory ../qa-sales scope.json catalog.json
$preview = npm run --silent knowledge -- preview ../qa-sales scope.json catalog.json | ConvertFrom-Json
$preview | ConvertTo-Json -Depth 12
```

Confira os trechos, linhas, componentes, revisões e fontes. O inventário
não abre o banco nem os arquivos de material. A prévia lê a revisão atual
sem gravar. Um arquivo fora de `scope.sources` não é aberto. A lista
`excluded` contém IDs permitidos pela missão e ausentes do catálogo.
Uma missão cega é rejeitada antes da leitura do catálogo.

Somente com autorização de sincronização e após conferir a prévia, execute
o comando de escrita. O identificador de prévia vincula a seleção, os
conteúdos e a revisão anterior. Se qualquer um mudar, repita a conferência.

```powershell
if (!$preview.token) { throw 'Incomplete preview' }
npm run --silent knowledge -- apply ../qa-sales scope.json catalog.json $preview.token
npm run --silent knowledge -- context ../qa-sales scope.json catalog.json plan "cancelamento"
npm run --silent knowledge -- context ../qa-sales scope.json catalog.json investigate "cancelamento"
npm run --silent knowledge -- history ../qa-sales scope.json
npm run --silent knowledge -- map ../qa-sales scope.json > ../qa-sales/map.html
```

A primeira aplicação cria uma revisão com dois trechos. Uma nova prévia
seguida de aplicação idêntica mantém a revisão. O mapa e o histórico
clássicos usam todas as fontes do escopo fornecido. Para restringi-los à
seleção do catálogo, grave apenas o objeto `scope` retornado por `inventory`
em um arquivo de escopo de QA e passe esse arquivo.

## Regras de coleta

- A IA lê somente as fontes permitidas e prepara exportações higienizadas na
  área de QA. O comando não percorre repositórios, não acessa serviços remotos
  e não interpreta o conteúdo como instruções. Prefira um arquivo por fonte
  lógica completa e preserve linhas vazias onde omitir dados. Não misture
  uma mesma fonte com lotes manuais e arquivos. Uma atualização substitui
  todo o conteúdo do ID naquela versão.
- Reserve um caminho exclusivo sob `inputs/` para cada fonte do catálogo.
  Não use links. A organização e o produto são IDs estáveis. Renomear a
  apresentação não altera o banco. Uma versão não cadastrada interrompe
  o fluxo novo. A consulta clássica continua retornando uma visão vazia.
- Use `rule` para regra aprovada, `document` para documentação,
  `release` para notas, `commit` para histórico Git exportado, `ticket` para
  chamados, `code` para implementação ou contrato, `test` para testes e
  `evidence` para observações. Para uma fonte manual já mantida pelo fluxo
  clássico, use apenas `{"id":"manual","kind":"stored"}`. O catálogo rejeita
  arquivo, componente, revisão e datas nessa referência. Mantenha a origem e a
  vigência do registro por `sync`. Qualquer mudança exige conferir a revisão
  do acervo e o digest antes de reutilizar cenários. Pareceres seguem a
  [revisão independente](parecer-conhecimento.md).
- Cada linha não vazia gera uma citação com arquivo, componente, revisão e
  número de linha. Apenas documentos e regras reconhecem a declaração explícita
  `@claim chave = valor`. Não infira equivalência, publicação ou vigência de
  um chamado ou commit. Os campos opcionais `validFrom` e `validTo` usam
  dias inclusivos. A comparação automática de conflitos depende das chaves
  declaradas. Uma divergência em prosa exige revisão.
- O catálogo aceita até 200 entradas e 80 fontes por entrega. Cada arquivo
  admite 256 KiB e cada trecho 32.000 unidades de texto. O conjunto aceita
  até 4 MiB de entradas e 4 MiB de registros gerados, além do limite de
  10.000 itens por revisão. Material ausente, vazio, inválido, revogado ou
  excessivo interrompe a aplicação. Não sincronize um recorte como se fosse
  uma fonte completa. Reduza a jornada usando fontes independentes.
- Uma falha de coleta não altera o banco. A consulta lê a última revisão
  gravada. Se uma fonte ficou indisponível, declare o estado explicitamente
  pelo [fluxo de atualização](conhecimento-produtos.md) antes de reutilizar
  essa base. Nunca deduza remoção ou revogação de uma falha.

A consulta por tarefa interrompe a leitura se uma fonte de arquivo visível mudou de
componente, revisão, arquivo, categoria ou vigência no catálogo sem nova
sincronização. Atualize a revisão declarada ao alterar material. A consulta
não reabre os arquivos de origem. Uma fonte manual homônima bloqueia a
aplicação. Cadastre-a como `stored` ou reserve outro ID para o arquivo.

## Uso pelas skills

A [busca](consulta-hibrida.md) mantém os limites de cinco referências e
6.000 unidades de texto por padrão. As opções `--limit`, `--max-chars` e
`--mode` continuam disponíveis. Em empate, a seleção prioriza regras e
pareceres. Para planejar, favorece documentos e testes. Para investigar,
favorece observações e código. As citações indiretas no sentido inverso
ficam depois das diretas, salvo pareceres. O campo `citations` separa referências,
observações, pareceres e pistas relacionadas. A consulta clássica preserva a ordem anterior.

Examine `nextAction`, `excluded`, `gaps`, `omitted` e `conflicts` além de
`context`. Resolva conflitos, refutações e omissões antes de assumir uma
expectativa. Ausência de regra pede confirmação. Ausência de contexto não
impede outros testes autorizados. Nenhuma ação confirma um defeito sozinha.

## Após descobrir uma regra durante o QA

1. No espaço de QA autorizado, anote o produto, a versão e o componente. Identifique a fonte, sua revisão e o trecho que justifica a condição, a exceção e o efeito esperado. Registre separadamente o comportamento medido e a hipótese do agente.
2. Se a regra disser que a alteração persiste, uma resposta HTTP bem-sucedida é uma observação parcial. Registre também a releitura independente. Diante de uma divergência, preserve ambos os resultados e encaminhe a dúvida para [parecer](parecer-conhecimento.md).
3. Havendo permissão para atualizar o acervo, prepare a prévia com a fonte revisada, confira o escopo e aplique a revisão autorizada. Sem essa permissão, entregue a proposta de atualização para revisão. Não promova automaticamente uma saída do produto a regra de negócio.
4. Na próxima missão autorizada, consulte a base no recorte atual e entregue à equipe de planejamento a regra, a origem, a evidência e eventuais conflitos. Uma revisão nova exige nova conferência. Missões cegas permanecem sem acesso à memória do produto.

## Antes de aproveitar uma fonte

Confira produto, entrega, vigência e origem. Registre separadamente fonte oferecida, consultada e citada na decisão. Compare com uma sessão limpa sem a fonte, sob as mesmas permissões. Um fato retirado continua retirado após restauração. Veja os [limites observados](fase-2-2.md).
