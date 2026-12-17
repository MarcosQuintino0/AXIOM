# Base de conhecimento por produto

[Voltar ao índice](README.md) · [Arquitetura](arquitetura.md)

> Conheça este sistema a partir dos repositórios e documentos indicados. Nas próximas investigações, mostre as regras aplicáveis, as mudanças recentes e o que ainda está em dúvida.

A ideia é reaproveitar o que um analista experiente saberia perguntar. O sistema deveria conseguir explicar **como sabe**, **para qual versão** e **com quais limitações**.

## Fontes e interpretação

| Material autorizado | O que pode ensinar | Cuidado ao interpretar |
|---|---|---|
| Código, contratos de API e metadados permitidos | Localização de comportamentos, entidades, efeitos e dependências | O comportamento implementado pode conter o defeito |
| Manuais, especificações e Confluence | Regra prevista, exceções e exemplos | A página pode se referir a outra versão ou unidade |
| Chamados do Zoho e critérios de aceite | Intenção, decisões e mudanças solicitadas | Solicitação, decisão aprovada e entrega são eventos diferentes |
| Commits e notas de versão | Quando e por que um comportamento mudou | Um commit ou rascunho não comprova que uma versão foi disponibilizada |
| Testes e evidências de QA | O que foi observado, verificado, refutado ou corrigido | Um teste aprovado pode deixar parte da regra sem verificação |

Já existem [fontes declaradas e consulta de chamado específico](../context.md), [grafo, regras e histórico](../inteligencia.md). O adaptador Zoho foi exercitado com respostas simuladas. A coleta histórica do Zoho e a leitura do Confluence são ideias em aberto. A consulta às fontes respeita o acesso da missão, com os arquivos do produto em somente leitura.

## Recorte implementado no [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13)

- [x] KB-01 e KB-03 em parte. O [comando local](../engenharia/conhecimento-produtos.md) recebe lotes por fonte e limita o contexto com referências, avisos e omissões. Descoberta automática de repositórios e resumos abrangentes continuam em estudo.
- [x] KB-02. A [consulta híbrida](../engenharia/consulta-hibrida.md) combina termos, equivalências declaradas, relações e vigência. A [avaliação](../../evals/results/consulta-hibrida.md) inclui um caso de piora de precisão. Vetores ficam como alternativa futura.
- [x] KB-06 e KB-07 em parte. O [mapa](../engenharia/mapa-produto.md) navega nas fontes de uma versão, mostra divergências, dependências, pareceres e lacunas. Inferir versões possivelmente afetadas e redigir documentação consolidada continuam em aberto.

## Piloto local em avaliação

- [x] O [cadastro e a prévia](../engenharia/onboarding.md) permitem selecionar uma entrega, conferir as citações e sincronizar arquivos locais. A preparação das exportações continua assistida.
- [x] Planejamento e investigação já podem recuperar contexto por tarefa. A busca clássica permanece disponível. Consulte os [resultados do piloto](../../evals/results/conhecimento-por-tarefa.md).
- [ ] Medir decisões reais de agentes com e sem contexto, repetir em casos reservados e reavaliar antes de ampliar a coleta. A consulta sintética não comprova ganho de descoberta.
- [ ] Validar coleta histórica e documentação viva após a decisão sobre o piloto.

## Capacidades desejadas

- [ ] **KB-01 · Conhecer o produto.** A ideia de `qa-onboarding` reúne inventário de fontes, módulos, jornadas, termos equivalentes, regras e histórico. O resultado mostraria o que foi lido, o que ficou de fora e o que exige decisão de negócio.
- [x] **KB-02 · Consulta híbrida.** Combinar palavras exatas, relações do grafo, regras estruturadas, memória temporal e histórico experimental. RAG significa recuperar referências relevantes para fundamentar a resposta da IA. Busca semântica poderia relacionar “desfazer pagamento” e “estorno”. SQLite, FTS5, relações em tabelas e vetores locais são alternativas em discussão. O benefício de embeddings e o custo de manutenção ainda são desconhecidos.
- [ ] **KB-03 · Contexto sob medida.** Diante de uma tarefa, recuperar regras aplicáveis, efeitos indiretos, defeitos relacionados, testes existentes e lacunas. Oferecer resumos com referências que o agente possa aprofundar sem carregar todos os documentos. Informar o que o orçamento deixou de fora.
- [x] **KB-04 · [Histórico e sincronização](../engenharia/conhecimento-produtos.md).** Reaproveitar o conteúdo inalterado e reavaliar relações dependentes quando uma fonte mudar. Distinguir remoção, indisponibilidade e revogação de acesso. Uma atualização incompleta preservaria a última revisão íntegra e mostraria a defasagem. Restrições de acesso prevalecem sobre qualquer revisão preservada, inclusive nos conteúdos derivados.
- [x] **KB-05 · [Conhecimento verificável](../engenharia/parecer-conhecimento.md).** Uma afirmação pode ser documentada, observada, inferida, confirmada, contraditória, desatualizada ou refutada. Manter origem e validade separadas da conclusão da revisão. Uma evidência revogada deixa de sustentar consultas futuras.
- [ ] **KB-06 · Mapa navegável do produto.** Relacionar funcionalidades, entidades, fluxos, regras, chamados, commits, releases, defeitos e testes. Mostrar também áreas pouco conhecidas, documentação ausente e versões possivelmente afetadas por um defeito anterior.
- [ ] **KB-07 · Documentação viva.** Responder perguntas funcionais com fontes e exemplos, destacar conflitos que mudam o resultado esperado e preservar a decisão do especialista com sua vigência.

## Exemplo de uma regra que mudou

Uma página antiga indica comissão de 5% sobre o valor bruto. O código usa 4% sobre o valor líquido. Um chamado solicita 4% e uma nota de versão menciona a alteração. Ainda precisamos saber se a nota foi publicada, a qual versão se aplica e se a regra vale para a categoria de vendedor testada.

Uma ficha útil guardaria o produto, assunto, condição, exceção, fórmula quando conhecida, unidade, versão dos componentes, vigência, trecho original, origem, revisão e evidências. Datas de solicitação, implementação, publicação e início de vigência podem divergir. Se faltar uma decisão, a pergunta ao especialista poderia ser “Em vendas anteriores ao fechamento, qual percentual vale para esta categoria?”.

O agente poderia então comparar a comissão de uma venda antes e depois do fechamento. Até resolver o conflito, a diferença é uma observação. O [parecer independente](../ciclo.md) continua sendo necessário para confirmar um defeito.
