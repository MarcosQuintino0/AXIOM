# Evidência e sequência de decisões

Um relato diz que o total do carrinho ficou em 20 quando a regra pedia 18.
Antes de usar esse relato, confira qual regra foi citada, quais execuções
chegaram à comparação e qual foi o parecer mais recente para aquela versão
do relatório. Se faltar o resultado original, comece por ele.

## Como usar

Na raiz do QA Intelligence, indique a pasta da sessão de QA com `mission.json`
e `.qa/state.json`. Use uma missão de laboratório local autorizada e aguarde
o término de qualquer comando que esteja escrevendo na sessão.

```sh
npm run --silent evidence:trace -- replay ./qa-session
npm run --silent evidence:trace -- check ./qa-session F1
```

Os dois comandos devolvem JSON na saída padrão e só leem os registros.
`replay` percorre a sequência documentada, sem abrir o produto, tocar no
navegador ou executar o plano. `check` acrescenta uma verificação para uso
em automação. O filtro opcional `F1` seleciona o achado e seus pareceres.
As lacunas compartilhadas de sessão, execuções e critérios continuam visíveis.

| Código de saída | Significado |
| --- | --- |
| 0 | Leitura concluída. No modo `check`, nenhum campo ou vínculo obrigatório ficou pendente |
| 1 | O modo `check` encontrou lacunas. Consulte `firstGap` e `gaps` |
| 2 | Comando inválido ou impossibilidade de ler a sessão com confiança. Confira a pasta, a autorização local, a identidade e o bloqueio |

**Um código zero não aprova a entrega.** Um achado refutado, inconclusivo ou
confirmado pode ter documentação completa. Para uma nova verificação manual,
consulte o [guia de reprodução](../guia-reproducao.md) e o [ciclo de revisão](../ciclo.md).

## Como ler a resposta

- `schema` identifica o contrato. `session`, `missionHash` e `reportHash`
  identificam a sessão e as revisões declaradas. Um relatório aberto ainda
  pode não ter resumo criptográfico.
- `decisions` organiza a verificação por dependência. O pedido vem primeiro,
  seguido pelas referências de risco, escolhas registradas, pares de plano e
  resultado, histórico de comandos, critérios, conclusão, achados e revisões.
  Cada entrada tem etapa, referência, data, fatos disponíveis e pendências.
- `timeline` ordena as referências datadas pelo instante registrado. Em caso
  de empate, mantém a ordem da verificação. Entradas sem data confiável ficam
  em `decisions` com `at: null`. O histórico antigo pode não ter horários.
- `firstGap` é o primeiro elo que a verificação não conseguiu demonstrar
  nessa ordem de dependências. Se estiver completo, vale `null`. `gaps`
  preserva as demais pendências, inclusive as que dependem de uma anterior.
- `evidence` reúne os relatos vinculados a um relatório íntegro. Em sessões
  abertas, relatórios inválidos ou investigações sem achados, a lista fica
  vazia. Consulte os critérios e as lacunas para distinguir esses casos.

Por exemplo, se o resultado original estiver ausente e também faltar um parecer,
o primeiro item da fila de correção é o resultado.

```json
{
  "stage": "observation",
  "ref": ".qa/E1/result.json",
  "code": "missing-artifact"
}
```

A ausência do arquivo demonstra uma lacuna documental. Ela não explica por que
o arquivo sumiu e não indica se o produto falhou. Preserve a sessão e procure
o registro original. Se for necessário repetir o teste, registre a nova execução
separadamente, sem preencher retroativamente os dados da primeira.

## Contrato comum por achado

A [API de leitura](../../src/modules/evidence-trace/index.ts) exporta
`readEvidenceTrace(qaRoot, finding?)` e os tipos `Evidence`, `EvidenceTrace`,
`EvidenceGap` e `TraceStep`. Use a API para alimentar outras visões da mesma
sessão. Confira sempre as lacunas antes de reutilizar um achado.

| Campos | Interpretação |
| --- | --- |
| `finding`, `title` | Identidade e título no relatório |
| `expected`, `observed`, `origin` | Resultado previsto, observação descrita e fonte declarada da regra |
| `setup`, `reproduction` | Preparação indicada na missão quando disponível e passos do relato |
| `records` | Execuções verificadas, caminhos relativos a `.qa/`, situação e hashes do plano e resultado |
| `environment`, `version` | Laboratório e versão declarada. `status: unknown` indica versão desconhecida. Uma versão conhecida traz `status: known` e `label` |
| `impact`, `alternative` | Consequência relatada e explicação alternativa documentada |
| `limitations` | Limites declarados para a investigação. Uma lista vazia é explícita. Um valor ausente ou inválido produz `null` e uma pendência |

## O que a verificação demonstra

1. Compara a missão com a identidade persistida, recusa uma sessão em uso e
   verifica se a missão ou o estado mudaram durante a leitura. Não cria
   sessão, histórico, arquivos de saída ou bloqueios.
2. Confere os hashes dos planos e resultados e recalcula os vínculos das
   asserções funcionais atingidas. Um critério exige o risco de origem
   `ticket` registrado com a referência e o título correspondentes. A lista
   `checks` pode mostrar `E1#2 failed`, que significa divergência no segundo
   passo de E1. Uma falha técnica não recebe crédito pelo critério.
3. Compara uma repetição com o plano, o resultado e, nas falhas de asserção,
   o passo, operador e valores do experimento original. Divergências ficam
   como `replay-mismatch` mesmo quando documentadas nas limitações.
4. Confere o relatório selado com as execuções e decisões da sessão, reaproveita
   as referências do `handoff` e só vincula pareceres à revisão correspondente.
   Se o último parecer do achado pertence a outro relatório, uma confirmação
   antiga não volta a valer.

A trilha usa apenas fatos e justificativas explícitos. Ela não reconstrói
raciocínio privado, não valida a interpretação de negócio, nem comprova a
independência de quem revisou. Os hashes identificam divergências em relação
aos registros locais. Eles não autenticam a autoria dos arquivos. A leitura
resume textos com o filtro do projeto e até 4.000 unidades UTF-16 por campo.
Não inclui os corpos brutos das respostas do produto. Trate o JSON como dado
local de QA e confira as citações nos arquivos originais.

## Validação em laboratório

Os [testes do contrato](../../tests/unit/evidence-trace.test.ts) e os
[testes de integração](../../tests/integration/evidence-trace.test.ts)
usam dados sintéticos, sessões temporárias e um executor simulado.

```sh
node --import tsx --test --test-concurrency=1 tests/unit/evidence-trace.test.ts tests/integration/evidence-trace.test.ts
```
