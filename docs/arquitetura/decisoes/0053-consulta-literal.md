# 0053 · Busca de chaves em fontes declaradas

Estado · Aceita · 2026-12-21

## Contexto

A busca por relevância retorna uma seleção de trechos. Quando o QA já conhece as chaves, precisa também localizar ocorrências tardias e saber se algum limite compromete a leitura.

## Decisão

Estender `context` com a opção local [--batch](../../investigation-intelligence.md). Uma chamada conta uma consulta da sessão. O modo lê apenas a lista explicitamente indicada, documentos e fontes locais da missão, sem consultar chamados ou cache. Aplica a proteção de conteúdo ao arquivo inteiro antes da seleção. Devolve caminhos, tipos, linhas numeradas e lacunas. Qualquer lacuna impede uma conclusão de ausência.

O primeiro argumento exato `--batch` passa a selecionar o novo contrato. Para pesquisar literalmente essa sequência, inclua-a na lista. Falha de entrada encerra o comando sem recorrer à busca por relevância. Nenhuma nova ferramenta, dependência externa ou persistência de consultas foi criada.

O leitor `read` aceita o caminho normalizado a partir das declarações da missão. A proteção compartilhada oculta o restante da linha quando um valor sensível entre aspas contém barras de escape ou aspas duplicadas. Formatos distintos podem interpretar esses delimitadores de maneiras diferentes. Isso pode ocultar informações vizinhas. O lote omite linhas modificadas e indica a lacuna.

## Consequências

Impacto MINOR no ciclo aberto. A [medição](../../../evals/results/contexto-lote.md) avalia localização em lote e diagnóstico guiado. O modo opcional pode descartar condições presentes nas linhas vizinhas. A pessoa que investiga precisa conferir o contexto e repetir o comportamento. Rever esta escolha se houver perda de evidência ou se a manutenção superar a utilidade da integração. A retirada do modo exige rever o contrato, o protocolo e o catálogo, sem migração de dados.
