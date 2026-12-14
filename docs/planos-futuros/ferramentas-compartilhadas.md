# Ferramentas compartilhadas

[Voltar ao índice](README.md)

**Qualquer skill pode usar uma ferramenta para qualquer finalidade útil dentro do seu escopo.** Isso inclui documentação, gestão, integrações, relatórios, desenvolvimento e economia de recursos, além da investigação funcional. A ferramenta pode ser uma biblioteca pronta, uma CLI, uma API, um servidor MCP, um projeto de código aberto ou código próprio.

A skill orienta uma decisão. A ferramenta realiza uma operação que pode ser reaproveitada em outras decisões. Um gerador de diagramas, por exemplo, pode servir a quem conhece um produto, explica um defeito ou documenta uma entrega.

## Criar, aproveitar ou combinar?

A pergunta recorrente é “Que recurso permitiria melhorar a qualidade, reduzir trabalho repetitivo ou diminuir o custo desta skill?”. Vale pesquisar soluções maduras antes de construir, comparar alternativas com a mesma tarefa e desenvolver o que estiver faltando. A escolha envolve precisão, tempo, tokens, custo agregado, licença, manutenção, privacidade, execução local e compatibilidade com os dados autorizados.

As capacidades abaixo têm nomes de referência. Não são uma lista de comandos instalados ou um compromisso de criar um programa por item.

## Uso geral

| Referência | Capacidade em discussão | Exemplo de uso |
|---|---|---|
| FER-A | Cadastro e seleção de produtos | Associar as fontes à organização correta e inspecionar a revisão da base |
| FER-B | Coleta, atualização e validação | Indexar documentos, apontar conflitos, rastrear origens e localizar lacunas |
| FER-C | Consulta de conhecimento | Recuperar contexto específico, explicar uma regra e comparar versões |
| FER-D | Integrações | Adaptadores de leitura para sistemas de chamados, documentos, Git e APIs |
| FER-E | Comunicação | Diagramas, manuais, guias ilustrados, HTML escuro, PDF e painéis |
| FER-F | Planejamento | Estimativa de esforço, cenários, divisão de tarefas e orçamento |
| FER-G | Automação e manutenção | Gerar dados sintéticos e seletores, localizar testes repetidos, frágeis ou obsoletos |
| FER-H | Qualidade de experiência | Medir desempenho, acessibilidade, compatibilidade e alterações visuais |
| FER-I | Eficiência dos agentes | Resumos rastreáveis, cache por produto, contexto sob demanda e medição de tokens |
| FER-J | Desenvolvimento da plataforma | Aproveitar a validação de skills, a CI e a gestão de PRs existentes ao avaliar novas utilidades |
| FER-K | Aprendizado | Registrar, revisar e recuperar padrões, medir eficácia e sugerir ferramentas para dificuldades recorrentes |

## Instrumentos para investigação funcional

- [ ] **INV-01 · State Diff.** Comparar estado antes e depois de uma ação. Ao editar o nome do cliente, notar se o limite de crédito também mudou. Separar valores voláteis, efeitos previstos e diferenças sem explicação.
- [ ] **INV-02 · State Explorer.** Representar transições válidas e sugerir caminhos ainda ausentes. Um pedido parcialmente pago, editado e depois cancelado pode produzir efeitos distintos do cancelamento simples. Aproveita o [mapa de fluxos](../fluxos.md).
- [ ] **INV-03 · Hypothesis Engine.** Identificar comportamentos incorretos ainda compatíveis com testes aprovados. Descontos corretos em compras de R$ 600 a R$ 800 não provam que existe limite mínimo ou teto. Que valor diferencia as explicações?
- [ ] **INV-04 · History Comparator.** Comparar históricos que deveriam levar ao mesmo resultado. Dois saldos de R$ 100, um após crédito único e outro após consumo parcial, só são equivalentes se origem e validade do crédito permitirem.
- [ ] **INV-05 · Business Rule Simulator.** Calcular um resultado esperado a partir de regra independente e confirmada, incluindo unidade, arredondamento e exceções. Copiar a fórmula do produto poderia reproduzir o defeito no simulador.
- [ ] **INV-06 · Blind Spot Analyzer.** Revelar dimensões esquecidas. Quarenta testes de venda à vista podem deixar todos os pagamentos parciais sem cobertura. Aproveita os registros de [regras e controles](../cobertura.md).
- [ ] **INV-07 · Test Data Factory.** Localizar dados sintéticos permitidos ou propor uma massa restaurável, por exemplo um cliente com devolução parcial e crédito a vencer. O preparo depende das operações autorizadas para o laboratório.
- [ ] **INV-08 · Time Lab.** Explorar mudanças de período, vencimentos, fusos e viradas de dia. Distinguir relógio do navegador, servidor e regra de negócio. O [relógio do navegador](../experiments.md) já tem suporte parcial.
- [ ] **INV-09 · Next Best Test.** Estimar qual experimento diferencia mais hipóteses com o saldo disponível. Considerar impacto, repetição, histórico e custo. Uma prioridade estimada não é uma probabilidade de encontrar um defeito.
- [ ] **INV-10 · Reproduction Minimizer.** Reduzir uma sequência longa mantendo preparação e a mesma falha. Estende a [redução de campanhas](../exploracao.md) a jornadas reproduzíveis em dados restaurados.
- [ ] **INV-11 · Test Effectiveness Lab.** Verificar se os testes detectariam comportamentos funcionais deliberadamente incorretos em simuladores de laboratório separados. Um teste que só verifica sucesso da operação pode aprovar o total errado.
- [ ] **INV-12 · Product Atlas.** Navegar pelas relações entre telas, processos, documentos, alterações, dados, defeitos e verificações de uma funcionalidade. É a visualização do [mapa do produto](conhecimento.md), sem duplicar o armazenamento.

Os instrumentos de investigação são uma família dentro da plataforma. Uma boa ferramenta pode atender a várias famílias. Por exemplo, comparar históricos também ajuda a explicar uma migração e a gerar documentação de uma mudança de regra.
