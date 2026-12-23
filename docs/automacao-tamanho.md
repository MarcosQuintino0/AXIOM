# Medida de tamanho da automação

O comando mede specs e arquivos de apoio de uma suíte. Ele só lê os fontes com análise estática,
sem importar nem executar o código, e não grava nada.

```sh
qa automation standards size --project DIRETORIO [--profile playwright|cypress|api] \
  [--spec-root RELATIVO] [--exceptions RELATIVO.json]
```

O resultado é consultivo. Ele não bloqueia a entrega e não altera o `standards check`.

## Limites

Um valor igual ao limite está dentro da orientação.

| Métrica          | O que mede                                                | Atenção acima de | Alto acima de |
| ---------------- | --------------------------------------------------------- | ---------------- | ------------- |
| `spec-lines`     | Linhas do arquivo de spec                                 | 150              | 200           |
| `test-lines`     | Linhas do corpo do teste                                  | 20               | 35            |
| `support-lines`  | Linhas de arquivo TS/JS em `src/`, fora da pasta de specs | 200              | 300           |
| `function-lines` | Linhas do corpo de função ou método                       | 30               | 50            |
| `spec-cases`     | Casos por spec, contando cada item parametrizado          | 15               | 25            |

Contam as linhas com código. Linhas em branco e só de comentário ficam fora. Em testes e funções
conta o corpo, sem as linhas que têm apenas a assinatura ou as chaves.

## Exceções

O arquivo fica dentro do projeto e é JSON estrito. Campos desconhecidos ou repetidos são recusados.

```json
{
  "schema": 1,
  "exceptions": [
    {
      "file": "tests/cart/total.spec.ts",
      "metric": "test-lines",
      "name": "CART-01",
      "reason": "Fluxo único que perde sentido se dividido",
      "reviewer": "qa"
    }
  ]
}
```

`name` é opcional e recebe o ID do teste ou o nome da função. Sem ele, a exceção vale para todos os
achados daquela métrica no arquivo. O achado continua listado como `justified`, com o motivo. Uma
exceção que não corresponde a nada aparece em `unusedExceptions`.

## Como ler

- `status` é `attention` quando há achado aberto ou problema de leitura, e `within-guidance` nos
  demais casos.
- `specs` e `support` trazem as medidas. `findings` traz o que passou dos limites.
- `comparisons` conta as comparações diretas de cada teste, apenas como informação. Muitas
  comparações não geram aviso.
- Ao tratar um achado, divida por comportamento ou extraia a preparação. Não remova comparações.
- `problems` lista arquivos ilegíveis, com erro de sintaxe, ligados por link ou listas
  parametrizadas sem prova estática.

## Limitações

- A contagem de comparações não segue funções auxiliares e não conta `should` do Cypress.
- Um registro sem ID legível conta como um caso, embora o inventário de casos o omita.
- Só `src/` é considerado apoio. Arquivos `*.d.ts` e a pasta `tools/` ficam fora.
