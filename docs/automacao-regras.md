# Catálogo de regras da suíte

O catálogo mostra em uma página cada código de regra, o que ele significa, de
onde veio e quais casos o citam. A equipe mantém um manifesto JSON. O comando
confere o manifesto contra as specs e devolve o Markdown de `docs/REGRAS.md`.

```text
docs/regras.json ──► qa automation rules render ──► markdown na saída JSON
       │                        ▲
       └── casos citados        └── IDs encontrados nas specs
```

O catálogo mostra mapeamento. Um código com caso ligado ainda depende da
execução, da revisão da comparação e do aceite do responsável pela regra.

## Escrever o manifesto

Guarde o manifesto na suíte, por exemplo em `docs/regras.json`.

```json
{
  "schema": 1,
  "title": "Regras da API de reservas",
  "document": "docs/REGRAS.md",
  "rules": [
    {
      "code": "RES-01",
      "area": "Cancelamento",
      "description": "Cancelar uma reserva devolve as vagas ao estoque",
      "source": {
        "title": "Contrato de reservas, seção Cancelamento",
        "revision": "3",
        "path": "docs/contrato.md#cancelamento"
      },
      "cases": [
        {
          "id": "RES-01-ESTOQUE",
          "spec": "tests/reservas/cancelar.spec.ts"
        }
      ]
    },
    {
      "code": "RES-02",
      "area": "Cancelamento",
      "description": "Uma reserva encerrada não pode ser cancelada",
      "source": { "title": "Contrato de reservas, seção Cancelamento", "revision": "3" },
      "cases": [],
      "gap": "Falta massa com reserva encerrada no laboratório"
    }
  ]
}
```

| Campo | Uso |
| --- | --- |
| `title` | Título da página gerada. |
| `document` | Caminho do Markdown dentro da suíte. Os links são calculados a partir dele. |
| `rules[].code` | Código usado pela equipe. Aceita qualquer convenção de uma linha. |
| `rules[].area` | Opcional. Agrupa as regras na leitura. |
| `rules[].description` | Regra em português, como o responsável a explicaria. |
| `rules[].source` | Nome e revisão da fonte. `path` é opcional e aponta para um arquivo da suíte. |
| `rules[].cases` | Casos que já existem nas specs. Deixe a lista vazia quando não houver caso. |
| `rules[].gap` | Opcional. Explica por que o código ainda está sem caso. |

Inclua **todos** os códigos conhecidos, inclusive os que estão sem caso. Não
cadastre casos planejados. O manifesto só recebe IDs que já estão no título de
um teste.

### Formato aceito

Os caminhos são relativos ao projeto. São recusados `..`, caminho absoluto ou
de rede, URL, link simbólico, diretório vinculado e nomes que parecem privados,
como `.env` ou um nome que contém `password`, `token` ou `secret` como
segmento. Por exemplo, `token-expirado.spec.ts` é recusado pelo filtro do
catálogo. Prefira um nome de comportamento como `sessao-expirada.spec.ts`.
O `document` precisa ficar em
`docs/` e terminar em `.md`. O manifesto precisa terminar em `.json`.

Os textos têm uma linha e tamanho limitado.

| Campo | Máximo |
| --- | --- |
| `title` | 160 caracteres |
| `rules` | de 1 a 2000 regras |
| `code` e `source.revision` | 80 caracteres |
| `area` | 120 caracteres |
| `source.title` | 200 caracteres |
| `description` e `gap` | 600 caracteres |
| `cases` | 500 por regra |
| `cases[].id` | 240 caracteres, na grafia de ID da suíte |

Campo desconhecido, tipo errado, `schema` diferente de 1, caminho recusado ou
chave JSON repetida interrompem o comando com uma mensagem de erro. Nesses
casos não há página nem lista de achados.

## Gerar a página

O comando recebe `--project` e `--manifest`. Uma suíte sem o marcador de projeto
de automação também precisa de `--profile playwright|cypress|api`. Use
`--spec-root` quando as specs estiverem fora da pasta padrão.

No Windows PowerShell, leia a saída como UTF-8 para preservar os acentos.

```powershell
$utf8 = [Text.Encoding]::UTF8
$OutputEncoding = [Console]::OutputEncoding = $utf8
$saida = qa automation rules render --project C:\QA\suites\reservas-api --manifest docs/regras.json | ConvertFrom-Json
$saida.findings | Format-Table severity, code, message
$arquivo = 'C:\QA\suites\reservas-api\docs\REGRAS.md'
if ($saida.markdown -and -not ($saida.findings | Where-Object severity -eq 'blocker')) {
    [IO.File]::WriteAllText($arquivo, $saida.markdown)
}
```

O comando não grava arquivos. Confira `findings` antes de salvar o texto e
revise a diferença se o documento já existir.

## Conferir se a página está atual

```powershell
qa automation rules check --project C:\QA\suites\reservas-api --manifest docs/regras.json
```

A conferência compara o arquivo em `document` com o texto esperado, sem
alterar nenhum dos dois. Diferenças de CRLF e de BOM são ignoradas. O campo
`documentStatus` vale `current`, `outdated` ou `missing`. Um arquivo ilegível
aparece como `outdated`, com o achado `document-unreadable`.

## Ler o resultado

| Campo | Conteúdo |
| --- | --- |
| `status` | `invalid` com algum `blocker`, `attention` só com `review`, `complete` sem achados. |
| `markdown` e `markdownHash` | Texto da página e seu SHA-256. |
| `summary.rules` | Total de códigos do manifesto. |
| `summary.mapped` | Códigos com todos os casos citados localizados e não excluídos. |
| `summary.pending` | Códigos com alguma citação não confirmada ou excluída. |
| `summary.uncovered` e `uncovered` | Quantidade e lista dos códigos sem caso ligado. |
| `summary.cases` | Total de citações. Um caso citado por duas regras conta duas vezes. |
| `findings` | `severity`, `code`, `message` e, quando houver, `rule` e `file`. |

A página começa com uma matriz de todos os códigos, cada um com descrição, casos
e situação. Depois vêm a lista dos códigos sem caso e o detalhe de cada regra,
agrupado por área. Só recebe link o que foi localizado.
`complete` quer dizer que não há achados. Não quer dizer que as regras foram
testadas.

## Resolver os achados

Os achados `blocker` são problemas objetivos.

| Código | O que aconteceu | Como resolver |
| --- | --- | --- |
| `case-not-found` | O ID não está em um título literal da spec citada. | Confira a grafia, maiúsculas inclusive, e se a spec tem erro de sintaxe. |
| `case-in-other-spec` | O ID está em outra spec. | Corrija `cases[].spec`. |
| `missing-spec` | A spec citada não existe. | Corrija o caminho ou retire a citação. |
| `unrecognized-spec` | O arquivo existe e o runner não o trata como spec. | Cite a spec certa ou ajuste o nome do arquivo. |
| `spec-outside-root` | A spec está fora da pasta de specs. | Mova a spec ou informe `--spec-root`. |
| `missing-source` | O arquivo de `source.path` não existe. | Corrija o caminho, maiúsculas inclusive. |
| `linked-path` | Há link no caminho ou o destino não é um arquivo comum. | Use o arquivo real, dentro da suíte. |
| `duplicate-code` | Código repetido, sem diferenciar maiúsculas. | Una as regras ou renomeie uma. |
| `duplicate-case` | O mesmo caso aparece duas vezes na regra. | Retire a repetição. |
| `document-conflict` | `document` coincide com uma fonte ou spec citada. | Escolha outro `document`. |
| `document-missing` | `check`: a página não existe. | Gere e salve a página. |
| `document-outdated` | `check`: o arquivo difere do texto esperado. | Gere de novo e revise a diferença. |
| `document-unreadable` | `check`: o arquivo não é texto UTF-8 legível. | Restaure o arquivo ou gere de novo. |
| `linked-entry`, `unreadable-spec`, `missing-spec-root`, `undiscoverable-spec` | O inventário de specs ficou incompleto. | Corrija o arquivo ou a pasta indicada. |

Os achados `review` pedem uma decisão de quem conhece a regra.

| Código | O que aconteceu | O que decidir |
| --- | --- | --- |
| `uncovered-rule` | Código sem caso ligado. | Planejar um caso ou manter a lacuna explicada em `gap`. |
| `stale-gap` | A regra cita casos e ainda tem `gap`. | Retirar o `gap` ou ajustar as citações. |
| `uncited-case` | Um caso da suíte não aparece em nenhum código. | Ligar a uma regra ou confirmar que não representa regra. |
| `excluded-case` | O caso citado está com `skip` ou `fixme`. | Reativar o caso ou registrar a exceção. |

## Limites

- A leitura das specs é estática. Título montado em tempo de execução não é
  reconhecido. Uma spec com erro de sintaxe bloqueia o inventário, mesmo
  sem citação no manifesto.
- No Cypress, um teste declarado só com o título fica pendente.
- A exclusão é reconhecida na declaração do caso, na suíte em volta, no corpo do
  teste e no arquivo inteiro. Um `skip` com condição também conta como exclusão,
  porque a condição não é avaliada. O reconhecimento usa as chamadas de
  `test.skip` e `test.fixme`. Chamadas em `testInfo` dentro de uma função
  dependem da conferência do resultado da execução.
- O comando não executa testes e não lê resultados.
- O comando não confere se o caso verifica de fato o que a descrição diz.
- A âncora de `source.path`, depois de `#`, vai para o link sem conferência.
- O conteúdo da fonte e a revisão informada não são conferidos.
