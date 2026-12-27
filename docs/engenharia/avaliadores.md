# Avaliar uma capacidade de QA

Use este roteiro no ambiente de engenharia, com Node 24 e dependências instaladas por `npm ci`. A aplicação não importa o avaliador. A [medição operacional](medicao-operacional.md) conserva as tentativas. A [ADR 0044](../arquitetura/decisoes/0044-auditoria.md) delimita a conferência independente.

## Fluxo e responsabilidades

```mermaid
flowchart LR
  Regra[Regra congelada] --> Juiz[Avaliador por área]
  Leitura[Estado relido sem o cliente] --> Juiz
  Operador[Operador isolado] --> Envelope[Resposta original]
  Envelope --> Extrator[auditBatch]
  Extrator --> Juiz
  Juiz --> Desvio[firstDeviation]
  Desvio --> Ledger[qa-mission/1]
  Ledger --> Painel[Observatório de missões]
```

1. Registre uma [hipótese](../governanca/experimentos.md) antes de editar. Fixe revisão, cliente, esforço, custo máximo, data, ordem, IDs de pares e hashes dos artefatos. Cada caso contém família, pedido, permissão, estado inicial, ação autorizada e condição verificável. Guarde a resposta esperada separada dos operadores.
2. Monte o laboratório com identificadores sintéticos. Restaure a massa a cada caso e confirme a restauração em outra leitura. Um único escritor controla os efeitos. Use uma cópia para retirar e devolver evidências. Nunca edite um produto investigado.
3. Defina o oráculo fora da implementação avaliada. Para Investigation, confirme intenção, efeito, entidade e prazo por leitura independente. Para Automation, vincule teste e tentativa à mesma regra nas versões com falha e com correção. Uma resposta HTTP favorável não comprova persistência. Uma hipótese de causa continua incerta até prova específica.
4. Entregue o lote ao extrator. Um lote bloqueado suspende a comparação inteira. Preserve as entradas e registre o incidente de avaliação, sem registrar erro do operador por defeito do extrator. A verificação de formato não resolve conflitos semânticos. Um juiz sem rótulo de braço deve revisar a frase e o indicador. Ausência de dados não é prova negativa.
5. Registre a primeira diferença observável, inclusive se estiver no juiz. Uma consulta sem dados comprovadamente ausentes na origem é diferente da perda de dados em trânsito. A primeira diferença entre referência e ferramenta exige verificar ambas antes de atribuir a causa. Marque incerteza se a etapa anterior não tiver sido observada. Preserve as tentativas falhas e as recusas.

## Exercício de extensão em sessão limpa

Crie um arquivo descartável `exemplo.mts` na raiz da cópia de engenharia. Use o exemplo como ponto de partida e troque a regra por outra regra sintética. Adicione uma injeção e um controle. Não edite o produto ou o algoritmo do painel.

```ts
import assert from 'node:assert/strict'
import { auditBatch, auditSchema, firstDeviation } from './scripts/observatory/missions/audit.ts'

const expected = { batch: 'labels', ids: ['case-1'] }
const responses = [{ id: 'case-1', response: { relatorio: { veredito: 'open' } } }]
const batch = auditBatch({ schema: auditSchema, batch: 'labels', responses }, expected)
assert.equal(batch.status, 'ready')
if (batch.status === 'ready') {
  const trace = {
    reference: 'open', tool: 'open', received: 'open',
    indicator: 'open', sense: 'open', collected: batch.verdicts['case-1'],
  }
  assert.equal(firstDeviation(trace).status, 'aligned')
  assert.equal(firstDeviation({ ...trace, received: 'closed' }).status, 'deviation')
}
```

Execute `node --import tsx exemplo.mts`. Saída zero indica que os dois controles passaram. Confira também a etapa da divergência. Remova apenas seu exemplo e confirme que o diff original foi preservado. O contrato aceita texto direto, objeto com `veredito` ou objeto com `relatorio.veredito`. Não envie ambos os campos. Um ID esperado por resposta, sem duplicatas. Configure o vocabulário permitido no avaliador da área e valide os bytes e a identidade antes de contar. O extrator não verifica a existência nem o conteúdo dos arquivos.

## Registrar uma área e suas métricas

Reutilize `qa-mission/1` e [seus campos](../../scripts/observatory/missions/types.ts). Defina uma família por área e objetivo estável, por exemplo `automation.persistencia`. Use `configuration` para separar modo nativo, ponte, teste determinístico e simulação, além de pacote experimental ou em uso. Identifique a skill no pacote. Em cada etapa registre em `objective` o pedido e o esperado independente, em `action` a operação e o observado e em `proof` o identificador sanitizado da prova. Inclua uma falha iniciada por `critical` para uma perda crítica. Guarde o original em local autorizado. O painel só exibe a referência.

Cadastre cenários genéricos em testes de engenharia e mantenha as massas externas fora do Git. Para acrescentar uma capacidade do produto, siga o [roteiro modular](extensao.md). Um novo avaliador pode consumir outro contrato de entrada e ainda gerar os mesmos registros de missão. Evite outra base ou uma média entre áreas. Mantenha Security isolada dos ensaios funcionais. O protocolo de uma área não valida outra.

- N0 e N1 exercitam mutações determinísticas e recontagem de respostas congeladas. Rode `node --import tsx --test tests/unit/mission-audit.test.ts` após o build.
- N2 usa sessões limpas e controles rápidos. N3 avalia uma área. Meça achados distintos confirmados, falsos positivos, perdas críticas e tokens por achado. Para automação, siga [M02 a M05](../automacao-criterios.md). N4 retoma a mesma missão e confere recibos, permissões e vigência.
- N5 exige campanha separada com reserva cega, autores isolados e critérios congelados. Não reutilize uma família exposta como inédita. Confira os [critérios de excelência](../criterios-excelencia.md).
- Na raiz, use `npm run measure -- missions import artifacts/missoes.json`. Para comparar com B, rode `npm run measure -- missions report B` e `npm run measure -- missions dashboard B`. Inspecione cada perda e o histórico das tentativas. Mudanças em modelo, modo, cliente ou protocolo ficam em séries distintas. Registre padrões e diferenças entre séries descritivamente. Não calcule vantagem pareada entre elas.
- Uma melhoria precisa superar a referência em critérios prévios com controles preservados. Some tokens de todas as tentativas do operador, incluindo cache sem duplicação, e divida pelos resultados comprovados. Separe preparo e juiz. Com zero acertos ou custo ausente, suspenda a alegação de economia. Rode `npm run antes-de-enviar` e valide com a CI do PR e a revisão independente. Uma suíte verde permite avaliar a integração técnica. Qualidade de missão exige o experimento correspondente.
