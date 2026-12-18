# Catálogo de ferramentas compartilhadas

Antes de implementar uma ferramenta, procure uma operação que já faça parte do trabalho. Por exemplo, a comparação de imagens pode servir a uma regressão visual ou à documentação de uma mudança. O catálogo inclui planejamento, comunicação, integração, manutenção e avaliação de skills.

## Como encontrar uma ferramenta

Execute na raiz do checkout com as dependências instaladas.

```sh
npm run tools -- list
npm run tools -- list --capability reporting
npm run tools -- list --skill qa-investigar --capability evidence
npm run tools -- show run
npm run tools -- show visual-diff
npm run tools -- show regression
```

A primeira consulta lista capacidades, skills e ferramentas. Os filtros são exatos e cumulativos. Uma capacidade válida ainda sem cadastro devolve uma lista vazia. Uma skill desconhecida produz erro. O filtro de skill consulta o campo `tools` de cada `skills/<skill>/contracts/capabilities.json`. A associação registra a finalidade declarada pela skill. As permissões continuam limitadas pela missão, pelo ambiente e pelas instruções do usuário.

| Necessidade | Capacidade | Exemplo de ferramenta |
| --- | --- | --- |
| Recuperar a observação anterior | `evidence` | `evidence` |
| Decidir o próximo caso | `planning` | `next` |
| Verificar um formulário | `accessibility` | `form-audit` |
| Ler linhas de uma exportação | `data` | `browser-csv` |
| Documentar dependências | `documentation` | `inspect:architecture` |
| Acompanhar evolução | `metrics` | `skills:dashboard` |
| Preparar uma entrega | `delivery` | `release` |

A consulta `show` apresenta o contrato, uma chamada de exemplo, as dependências e os efeitos possíveis. Os nomes de arquivos e variáveis dos exemplos representam entradas que o operador precisa preparar. O catálogo apenas lê metadados e analisa o código. Ele não executa exemplos, acessa produtos ou confirma a instalação de programas externos.

## O que o catálogo verifica

A base fica em [quality/tools.json](../../quality/tools.json). Cada definição tem um ID único, versão inteira do contrato, capacidades, recursos, efeitos, entrada, saída e exemplo. A versão do pacote aparece separadamente em `packageVersion` no relatório. O número do contrato não representa a versão instalada de Git, npm ou outras ferramentas externas.

| Tipo | Verificação |
| --- | --- |
| `qa` | Todos os comandos da [CLI](referencia-cli.md) devem estar representados. O exemplo segue os argumentos declarados. Operações de sessão precisam indicar missão e registro da chamada. |
| `library` | A exportação pública de regressão, sua declaração de tipos e a função precisam existir. O catálogo mostra os campos do contrato TypeScript. |
| `module` | A função precisa estar exportada em `src/tools/<id>.ts`. O exemplo é conferido pela sintaxe, pelo nome e pela quantidade de argumentos. |
| `script` | A chave precisa existir nos scripts do pacote e corresponder ao comando de exemplo. |
| `external` | A declaração identifica o programa de apoio e o exemplo começa com o comando informado. Disponibilidade e autorização precisam ser verificadas no ambiente de uso. |

O catálogo descreve pontos de entrada reutilizáveis. Funções auxiliares privadas e cada script administrativo do projeto não precisam de um cadastro próprio. A validação estrutural complementa os testes de comportamento. Ela não comprova a correção de uma regra de negócio.

O campo `determinism` distingue resultados reproduzíveis para entradas fixas (`fixed`), dependentes de um estado local preservado (`stateful`) ou sujeitos ao navegador, relógio ou serviços do ambiente (`environment`). Leia `effects` antes de usar uma ferramenta. Por exemplo, consultar evidência registra a chamada em `session-log`. Executar um experimento pode também atualizar a sessão, gerar arquivos e realizar ações autorizadas no laboratório. Em `product-map`, os efeitos reúnem as operações possíveis e não concedem acesso. Consultar `criterion` ou `plans` não autoriza escrita. O efeito `library-write` cobre o registro explícito de plano (`plan-record`) e a manutenção do índice privado (`index-rebuild` e `index-recover`). Uma lista vazia declara ausência de efeitos persistentes para a operação descrita.

## Como cadastrar uma nova operação

1. Consulte a capacidade e compare as entradas, a saída, os recursos e os efeitos com a necessidade. Se houver sobreposição, explique por que a operação existente não atende.
2. Implemente a menor unidade reutilizável, com dados sintéticos e testes para o resultado esperado, entrada inválida e uma condição que altere o resultado. Mantenha rascunhos fora do catálogo.
3. Para um módulo, crie `quality/tools/<id>.json` com um único objeto. O nome do arquivo, o ID e o módulo devem coincidir. O exemplo abaixo pressupõe uma função exportada chamada `runReceipt` em `src/tools/receipt.ts`.
4. Atualize o contrato das skills que passaram a usar a operação. Ao alterar o significado da entrada, da saída ou dos efeitos, aumente `version` e preserve a comparação separada por versão.
5. Execute `npm run tools:check` e `node --import tsx --test tests/contracts/tool-catalog.test.ts`. O primeiro gera `artifacts/engineering/tools.json` com os contratos e vínculos validados. Uma falha de validação substitui o resultado anterior e devolve código de saída 1.

```json
{
  "id": "receipt",
  "kind": "module",
  "symbol": "runReceipt",
  "version": 1,
  "capabilities": ["reporting"],
  "determinism": "fixed",
  "resources": ["node"],
  "effects": [],
  "input": "Synthetic receipt line items",
  "output": "Item count",
  "example": "runReceipt(items)"
}
```

## Métricas locais opcionais

Somente uma chamada explícita a `record` com `QA_TOOL_METRICS=1` grava uma observação. O operador informa o resultado da execução e a duração em milissegundos inteiros de 0 a 86.400.000. Os resultados aceitos são `passed`, `failed` e `blocked`. Uma ferramenta pode concluir a operação com sucesso e demonstrar uma falha do produto. Registre o resultado da **operação**.

Exemplo de sintaxe em PowerShell para uma execução já medida. Substitua o resultado e o tempo pelos valores observados.

```powershell
$env:QA_TOOL_METRICS = '1'
npm run tools -- record run --outcome passed --duration-ms 120
Remove-Item Env:QA_TOOL_METRICS
npm run tools -- stats
```

O arquivo local `artifacts/tool-metrics/usage.jsonl` contém somente ID conhecido, versão do contrato, resultado e duração. Caminhos, produtos, argumentos, conteúdo de sessões, observações do produto e identificadores pessoais ficam fora do registro. O arquivo não é enviado à CI pelo catálogo. Para descartar o histórico, remova esse arquivo local.

`stats` separa as amostras por ferramenta e versão, com quantidade por resultado, duração total e média. Uma lista vazia indica ausência de medições. As amostras manuais não representam todas as execuções nem medem sozinhas a eficácia de uma skill.
