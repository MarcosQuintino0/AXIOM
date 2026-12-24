# Consulta híbrida de conhecimento

A consulta recupera trechos e suas fontes para ajudar a formular ou conferir
uma hipótese funcional. Uma semelhança textual não decide qual regra vale. Se
uma nota de versão e um manual discordarem, examine a data, a versão e a
aplicabilidade antes de usar qualquer deles como resultado esperado.

## Limite entre leitura e consulta

Obtenha a visão por meio de [readKnowledge](../../src/context/knowledge/index.ts)
para a organização, produto, versão, data e lista explícita de fontes da missão.
Releia a visão depois de qualquer mudança de acesso. Uma visão entregue antes da
revogação é uma cópia de dados, sem atualização automática. A camada de leitura
recusa avaliações cegas. Não componha visões manualmente nem reaproveite o
resultado de outro produto.

Passe a visão para [searchKnowledge](../../src/modules/knowledge/index.ts).
O módulo de busca não lê arquivos, abre conexões, grava consultas nem aceita
alterações de escopo na pergunta. Os registros, inclusive aqueles que parecem
instruções, são material de consulta.

```ts
const view = readKnowledge(qaRoot, scope)
const result = searchKnowledge(view, {
  text: 'desfazer pagamento',
  mode: 'hybrid',
  limit: 5,
  maxChars: 6000,
})
```

O exemplo mostra os limites padrão. A pergunta aceita até 2.000 caracteres.
O limite de registros varia de 1 a 100. O orçamento varia de 1 a 100.000
unidades de texto UTF-16, medidas por `String.length`. Não equivale a tokens.

## Como registrar uma equivalência

Um documento ou uma regra deve declarar expressamente a equivalência no
próprio produto. O registro precisa de origem, linha e versão como os demais.
Um exemplo sintético seria o seguinte item de uma fonte autorizada.

```json
{
  "id": "glossario-1",
  "source": "manual",
  "kind": "document",
  "origin": "termos.md",
  "line": 7,
  "version": "2",
  "text": "Neste produto, desfazer pagamento significa estorno.",
  "claim": { "key": "term:desfazer pagamento", "value": "estorno" }
}
```

A chave reservada `term:` permite reconhecer a expressão completa nas duas
direções. O glossário fornece a origem da associação e não ocupa um lugar
entre as evidências da regra. Um chamado ou uma semelhança entre produtos
não define sinônimos. Quando a mesma expressão tem significados incompatíveis,
a busca suspende a expansão e mostra o conflito pertinente. Não há expansão
transitiva, embeddings ou serviço de linguagem.

## Como os resultados são ordenados

1. Descarte as fontes marcadas como desatualizadas, outras versões e registros
   fora da vigência. As duas datas do intervalo são inclusivas.
2. Nos dois modos, compare o texto e a afirmação estruturada por palavras
   inteiras, ignorando caixa e acentuação. A cobertura das palavras distintas
   da consulta vale até um ponto. A expressão completa acrescenta quatro.
   Uma lista curta de palavras frequentes é omitida da cobertura.
3. Em `hybrid`, uma equivalência comprovada acrescenta dois pontos. A busca
   considera uma única relação explícita a partir de um resultado direto.
   Uma referência em `derivedFrom` permite procurar a origem ou a consequência
   com 30% da pontuação do resultado. Uma posição conflitante pode entrar com
   90%. Cada registro aparece uma única vez. Empates usam o identificador.
4. O modo `lexical` serve de comparação. Ele conserva os mesmos documentos,
   citações, restrições e alertas de conflito, sem expandir por termos ou
   relações. A pontuação representa ordem de leitura e não probabilidade de
   acerto.

## O que entregar ao agente

Use `context` como o texto limitado. Ele contém um objeto JSON com o escopo,
a revisão e os trechos selecionados. `hits` apresenta os mesmos registros
estruturados. Cada um inclui o identificador, a fonte, a origem, a linha,
o resumo criptográfico `digest`, a versão e a vigência conhecida. `matched`
informa as palavras que coincidiram. `via` cita a fonte de uma equivalência
ou a relação usada. `conflictCount` e até cinco identificadores alertam sobre
outras posições mesmo se os demais trechos não couberem.

O limite inclui a serialização das citações e do escopo. Trechos grandes
demais são pulados por inteiro para que uma evidência menor ainda possa
entrar. Sem trecho elegível que caiba, `context` fica vazio.

Mantenha os diagnósticos separados do texto enviado ao agente.

| Campo | O que conferir |
| --- | --- |
| `usedChars` | Tamanho exato de `context` |
| `omitted.budget` | Candidatos que não couberam no saldo restante |
| `omitted.limit` | Candidatos restantes após atingir o número máximo de resultados |
| `omitted.inactive` | Registros da visão descartados por defasagem, versão ou vigência, antes da busca |
| `gaps` | Lacunas de fonte indicadas pela leitura autorizada, inclusive dependências ausentes |
| `conflicts` | Grupos conflitantes pertinentes, inclusive quando houve omissões |

Uma consulta vazia não prova ausência de regra. Procure um termo do manual,
verifique as lacunas ou peça a fonte aplicável. Confira a [comparação
sintética](../../evals/results/consulta-hibrida.md) antes de aumentar o
contexto disponível.

## Exceções e pareceres

Com `--continuation` em `query` ou `context`, a busca usa o saldo depois
dos resultados principais para anexar a próxima linha da mesma fonte
gerenciada, de mesma espécie, origem, versão e vigência. Apenas regras
e documentos diretos ou equivalentes podem iniciar a expansão. A linha
deve começar por “exceto”, “salvo” ou “a menos que”, com conteúdo.
Listas com marcador, linhas em branco entre trechos, afirmações estruturadas
e condições com outra redação podem ficar de fora. Não há encadeamento.
`omitted.continuation` conta apenas candidatas sem espaço. Zero não
significa que a regra esteja completa.

Confira `disputedBy` para contestação bloqueante, `disputedDerivatives`
para ressalvas sobre derivações e `authorityIncomplete` quando a avaliação
estiver incompleta. Os sinais ficam dentro de `context`. A consulta por tarefa
traz também `alerts` fora desse orçamento com até cinco IDs por grupo e a
contagem total. O campo `rule` identifica o registro afetado, inclusive
documento ou parecer. Leia o texto original e confira as
[regras de revisão](parecer-conhecimento.md) antes de decidir.
Veja a [medição local](medicao-conhecimento.md).
