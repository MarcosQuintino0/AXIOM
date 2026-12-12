# Análise de impacto

Execute a análise na pasta da missão. Informe termos de negócio quando quiser dar prioridade a uma parte da mudança.

```powershell
node src/cli.mjs --root C:/QA-sessoes/faturamento impact "fatura confirmação"
```

Preencha `repositories` com os repositórios Git locais autorizados. Os caminhos são relativos à pasta da missão, com `.` para a raiz. `base` e `head` devem identificar commits ou referências locais. A comparação usa os dois commits diretamente. Liste em `sources` cada arquivo autorizado que ajude a seguir dependências, incluindo clientes, serviços e testes. Use `documents` para contratos e documentação.

```json
{
  "mode": "ticket",
  "prompt": "Avaliar a alteração na confirmação da fatura",
  "repositories": [
    { "name": "frontend", "path": "web", "base": "origin/main", "head": "HEAD" },
    { "name": "backend", "path": "api", "base": "origin/main", "head": "HEAD" }
  ],
  "sources": [
    "web/src/invoices.ts",
    "web/tests/invoices.test.ts",
    "api/src/routes.py",
    "api/src/invoice_store.py"
  ],
  "documents": ["contratos/invoices.yaml"]
}
```

## Como ler o JSON

- `changes` registra o status do arquivo, commits, símbolos vistos no diff e linhas editadas. `lineCounts` conta as linhas presentes nos trechos coletados. `nodeId` liga cada alteração ao seu arquivo no grafo.
- `nodes` contém arquivos, símbolos, rotas, tabelas, testes e documentos. `edges` descreve as relações, com arquivo, linha e versão em `evidence`. `observed` indica uma declaração colhida no texto. `inferred` indica uma associação estática possível, como um import resolvido por caminho ou um consumidor que usa o mesmo método HTTP e caminho.
- `impactPaths` liga cada alteração aos destinos alcançáveis e lista as relações percorridas. É registrado o primeiro caminho de menor comprimento para cada destino. Um caminho que passa por uma inferência tem confiança `inferred`.
- `risks` ordena hipóteses por prioridade, com evidência e vínculos a mudanças e destinos. Use `high`, `medium` e `low` para orientar a investigação. Os termos da consulta influenciam a ordem dentro da prioridade e a escolha dos caminhos do diff quando o limite Git é atingido.
- `coverage.status` é `unknown`. Os identificadores em `coverage.tests` apontam para testes encontrados no escopo. Em uma mudança, a lista reúne os testes alcançados no grafo. A cobertura exige validar as asserções, o cenário e a execução.
- `gaps` registra fontes indisponíveis, escopo incompleto ou coleta truncada. `provenance.repositories` fixa os commits e `provenance.files` registra hashes do texto lido e redigido. A evidência `workspace` é conteúdo da árvore de trabalho explicitamente autorizada. As versões `base` e `head` referem-se aos trechos dos commits.

## Alcance

A análise lê diffs locais e os arquivos explícitos. As heurísticas identificam, entre outras formas, imports locais em JavaScript e TypeScript, Python, Ruby e Rust, declarações comuns em várias linguagens, rotas HTTP literais, caminhos com parâmetros, SQL e referências HTTP em Markdown e no bloco `paths` de OpenAPI YAML. Prefixos montados dinamicamente, aliases, injeção de dependências, SQL gerado e correspondência entre serviços dependem de confirmação. O mesmo método e caminho podem existir em serviços diferentes. Uma tabela com o mesmo nome pode pertencer a bases distintas.

São analisados até quatro repositórios, vinte arquivos alterados por repositório e oitenta arquivos declarados, com até 256 KiB cada. O grafo tem limites de 320 nós, 640 relações, cinquenta destinos por alteração e oito relações por caminho. O leitor Git usa as mesmas verificações locais do [coletor de contexto](context.md). A análise usa o texto disponível em cada execução, sem rede ou cache persistente.
