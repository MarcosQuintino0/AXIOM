# Mapa do produto

O mapa reúne as referências de **uma organização, um produto e uma versão**
na data escolhida. Abra o HTML na pasta privada de QA com JavaScript local
ativado. O cabeçalho identifica o produto, a versão, a revisão e a data de
referência. Uma revisão zero indica que a consulta não encontrou revisão
aplicável. Confira o escopo antes de interpretar uma lista vazia.

**O arquivo é uma cópia estática e contém todos os itens da visão recebida.**
Filtrar a tela apenas muda o que aparece. Ao revogar uma fonte ou reduzir o
acesso, invalide e descarte as cópias anteriores, inclusive as que contenham
itens derivados. Gere um novo mapa com as permissões atuais. A revogação na
base não altera arquivos já exportados. Mantenha o HTML na área de QA
autorizada, fora do Git e dos repositórios do produto.

Para gerar o arquivo com o comando `map`, siga o [exemplo local](conhecimento-produtos.md).

## Investigar uma divergência

Imagine que o manual prevê 5% de comissão e uma venda registrou 4%.

1. Abra **Conflitos** e busque a chave da comissão. Cada valor leva ao item
   que o declara. A divergência indica uma pergunta em aberto.
2. Abra a regra e confira origem, linha, versão e vigência. Se o item estiver
   defasado, verifique a fonte direta e as referências da seção **Deriva de**.
   Em **Usado por**, confira quais registros dependem desse item.
3. Use **Voltar** para retornar à consulta anterior. Abra a observação da
   venda e compare a categoria, a data e a unidade de cálculo antes de
   concluir se a regra se aplica.
4. Abra **Fontes** para conferir os itens de cada origem e **Lacunas** para
   entender o que ficou de fora. A falta de documentação ou uma dependência
   indisponível pode exigir nova coleta dentro do escopo permitido.

A busca considera todos os termos na seção ativa, em qualquer ordem, sem
distinguir maiúsculas ou acentos. Em **Itens**, pesquise por identificador,
tipo, texto, origem, fonte, versão, chave ou valor. Busque `defasado` para
localizar referências com esse aviso. A lista mostra até oito resultados por
página. No celular, selecione um item para chegar aos detalhes e use
**Voltar ao índice** para retornar à busca.

| Seção | O que o contador representa |
| --- | --- |
| Itens | Registros presentes na visão, inclusive os marcados como defasados |
| Fontes | Fontes distintas citadas em itens ou lacunas, inclusive as sem registros visíveis |
| Conflitos | Chaves com valores divergentes identificadas pela visão autorizada |
| Lacunas | Ocorrências de ausência, remoção, revogação, indisponibilidade, vigência insuficiente ou dependência inacessível |

## Gerar e verificar

Na raiz do projeto, substitua `QA_ROOT` pela pasta privada de QA e
`escopo.json` pelo caminho relativo do escopo autorizado nessa pasta.
Escolha um nome novo para preservar exportações anteriores ainda válidas.
O comando envia o HTML à saída padrão. Descarte o arquivo se o comando falhar.

```sh
node --import tsx scripts/knowledge.ts map QA_ROOT escopo.json > QA_ROOT/mapa-2.1-r6.html
```

O [renderizador](../../scripts/knowledge-map/index.ts) recebe o resultado
de [readKnowledge](../../src/context/knowledge/index.ts) no escopo da missão.
O chamador aplica as [permissões do produto](conhecimento-produtos.md)
antes da renderização. Use uma nova leitura ao mudar o escopo, a versão ou
a data. Em missões cegas, mantenha a base desligada.

O mapa usa as relações explícitas de `derivedFrom` e as chaves de `conflicts`.
Os nomes dos arquivos citados aparecem como texto. A navegação funciona
offline, sem consultar o produto ou abrir os caminhos indicados nas fontes.
A busca se limita ao conteúdo exportado e inclui itens defasados para
inspeção. A [consulta híbrida](consulta-hibrida.md) exclui esses itens.

Para reproduzir os [testes do mapa](../../tests/browser/knowledge-map.test.ts)
com dados sintéticos e Chromium local, siga os [padrões de engenharia](padroes.md)
e execute na raiz do projeto.

```sh
node --import tsx --test --test-concurrency=1 tests/browser/knowledge-map.test.ts
```
