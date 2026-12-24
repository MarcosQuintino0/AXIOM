# Tela e API juntas

Use quando o pedido envolve os dois lados de uma tela. Antes, peça a pasta do código k6 (nunca presuma) e monte **uma** missão com os dois blocos: a [da API](../../qa-performance-api/references/missao.md) mais `telas` e [`frontend`](../../qa-performance-tela/references/roteiro.md). Rode tudo da mesma pasta de trabalho, fora do produto.

## Ordem

1. **Uma medida da tela primeiro:** `qa performance medir-tela --missao missao.json --roteiro tela.json --versao original --id TELA-antes`.
2. **Ponte:** `qa performance ponte --missao missao.json --medida-tela TELA-antes`. A saída diz quais rotas pesam nesta tela, o ganho máximo de cada uma e o que não seria sentido. Se nenhuma pesa, analise só a tela.
3. **Analisar os dois lados**, pela [qa-performance-api](../../qa-performance-api/SKILL.md) (só as rotas da ponte) e pela [qa-performance-tela](../../qa-performance-tela/SKILL.md). Com subagentes, um por lado: passe os limites de QA, os caminhos dos arquivos (missão, roteiro, `causas.md`) e o texto curto da ponte, nunca o conteúdo dos arquivos. Um lado conta ao outro o que o afeta: campo sem uso, busca em lote que falta, chamada em fila ou repetida, ordem ou formato que muda.
4. **Uma medição por vez na máquina**, k6 ou navegador. Os agentes leem em paralelo, mas não medem em paralelo.
5. **Provar cada lado** como na skill dele (`comparar` na API, `comparar-tela` na tela).
6. **Provar juntos**, quando os dois têm mudança que vale: `qa performance comparar-conjunto --missao missao.json --roteiro tela.json --api-alterada NOME_API --tela-alterada NOME_TELA --medida dados-prontos --id TELA-juntas`. Mede hoje, só a API, só a tela e as duas. Se a tela nova precisa de uma rota nova, acrescente `--tela-depende-da-api`: mede hoje, só a API e as duas. Reserve até uma hora, em segundo plano, e aguarde o aviso de término, sem laço de consulta. Interrompeu, repita o mesmo comando.
7. Se a saída pedir novo teste de carga (a tela passa a chamar mais a API), rode o `comparar` das rotas citadas com o novo padrão de chamadas e anote o `--id` em `comparacao_api` do achado de tela.
8. **Um `achados.json`** com `achados` (API), `achados_de_tela` e, se houve o passo 6, `telas_inteiras`. Depois `qa performance relatorio --missao missao.json --achados achados.json`.

```json
{ "telas_inteiras": [{ "comparacao": "TELA-juntas", "tela": "PERF-101", "api": "PERF-001" }] }
```

Correção de tela que também muda o servidor, sem achado de API: este passo basta como prova. Declare `servidor` no achado de tela e ponha o `--id` em `comparacao`, como nos [achados de tela](../../qa-performance-tela/references/achados.md).

`tela` é o `id` de um achado de tela e `api` o de um achado de API, com as mesmas versões medidas. Use `relacionados` no achado de tela quando um chamado precisa ser publicado antes do outro.

## Como contar o resultado

O ganho total é sempre hoje contra as duas juntas, nunca a soma dos lados. Se um lado não ajudou, diga. Responda em português simples e curto: o que demora, o que cada lado resolve, o total provado, a ordem de publicação e o que falta conferir.
