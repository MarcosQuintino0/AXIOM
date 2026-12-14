# Excelência do QA Intelligence

Escopo aprovado em 14/12/2026. Este registro complementa as propostas anteriores.
Marcar a entrega após integração na develop com PR e evidência. Uma parte pronta
não encerra uma linha maior. Uma meta sem amostra continua sem medição.
A publicação na main continua sujeita à autorização específica do proprietário.

Consulte o [balanço do ciclo](balanco.md) para comparar versões, entender os
limites das amostras e reproduzir a leitura do painel. Uma caixa preenchida
indica entrega do mecanismo e da validação indicada no PR. Para a mutação,
a calibração cobre o piloto. A comparação humana depende de haver leitores.

## Decisão de qualidade

- [x] Fluxo de trabalho isolado, revisão independente e validação do SHA antes de integrar. [PR 2](https://github.com/MarcosQuintino0/QA-inteligence/pull/2).
- [x] TypeScript estrito, formatação, lint, build e testes. [PR 4](https://github.com/MarcosQuintino0/QA-inteligence/pull/4) e [PR 5](https://github.com/MarcosQuintino0/QA-inteligence/pull/5).
- [x] Limites de 50 linhas por função, 450 por arquivo, profundidade 3, complexidade 12, documentação pública, imports, uso inseguro de tipos, ciclos, duplicações e controle de dívida decrescente. [Regras vigentes](../engenharia/qualidade.md).
- [x] Centralizar os controles em bloqueio, alerta com justificativa e informação. Mostrar o motivo, a evidência e a correção. Ausência de verificação obrigatória impede aprovação. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).
- [x] Verificação rápida local, análise de mudanças e suíte no PR, verificações pesadas periódicas e compatibilidade completa da candidata. Controlar custo de IA por orçamento aprovado. [PR 11](https://github.com/MarcosQuintino0/QA-inteligence/pull/11).
- [x] Exibir tendências de saúde de engenharia em HTML escuro, com detalhes por versão e sem média que oculte falhas críticas. [PR 6](https://github.com/MarcosQuintino0/QA-inteligence/pull/6).

## Engenharia e arquitetura

- [x] Detectar código morto, dependências e exportações inutilizadas, preservando APIs públicas e carregamento dinâmico. Avaliar Knip. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).
- [x] Medir complexidade cognitiva, sinalizar mais de quatro parâmetros, TODO sem referência, conversões injustificadas e tratamento vazio de erros. Avaliar ESLint SonarJS. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).
- [x] Verificar camadas desconhecidas e pastas internas. Publicar o mapa de dependências, consumidores e alterações. [PR 7](https://github.com/MarcosQuintino0/QA-inteligence/pull/7).
- [x] Inspecionar fronteiras internas, novas camadas, dependências de produtos no núcleo, contratos fora de lugar, lógica na CLI e alterações sem decisão arquitetural. Gerar mapa navegável e destacar acoplamento crescente. [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/pull/12).
- [x] Cruzar tamanho, complexidade, frequência de mudança, defeitos, dependências, cobertura, importância e esforço para priorizar refatorações. Indicar dados ausentes. [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/pull/12).
- [x] Eliminar a dívida estrutural inicial de 202 ocorrências em 39 arquivos sem elevar limites. Priorizar critic, compileScenario, compare e impact. [PR 8](https://github.com/MarcosQuintino0/QA-inteligence/pull/8).
- [x] Padronizar geradores create:skill, create:tool, create:module e create:integration com documentação, contratos e testes adequados, sem sobrescrever trabalho existente. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).
- [x] Conferir comandos, exemplos executáveis, contratos públicos, links e referências da documentação. Destacar recursos experimentais e gerar referências a partir dos contratos. [PR 10](https://github.com/MarcosQuintino0/QA-inteligence/pull/10).
- [x] Validar instalação limpa de um pacote real, comandos anteriores, JSON, sessões históricas, relatórios antigos, regressões geradas, versões, recursos estáticos, Windows e Linux. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).

## Eficácia e confiabilidade dos testes

- [x] Medir linhas e ramos alterados, inclusive arquivos ausentes da execução. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).
- [x] Medir a cobertura das mudanças e calibrar 90% de linhas e 85% de ramos. Evitar exclusões silenciosas. [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13).
- [x] Experimentar StrykerJS. Medir mutações detectadas, sobreviventes e equivalentes. [PR 10](https://github.com/MarcosQuintino0/QA-inteligence/pull/10).
- [x] Calibrar no piloto a meta de mutação de 80% no conjunto e 90% no arquivo crítico. [Medições e alcance](../../evals/results/mutacao.md). [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13).
- [x] Recusar rascunhos, marcações de testes desligados e correções sem nova asserção detectável. Alertar sobre perda de asserções. [PR 9](https://github.com/MarcosQuintino0/QA-inteligence/pull/9).
- [x] Identificar instabilidade por repetição, sem conceder sucesso a arquivos vazios. [PR 10](https://github.com/MarcosQuintino0/QA-inteligence/pull/10).
- [x] Exigir regressão para correções, identificar testes desativados, instáveis ou ignorados sem justificativa e bloquear perdas detectáveis de asserções sem substituição revisada. [Limites do controle](../engenharia/integridade-testes.md). [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13).
- [x] Adicionar propriedades geradas, contratos, snapshots, comparação com versões preservadas, regressão visual e compatibilidade de dados históricos. [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/pull/12).
- [x] Reconciliar tentativas interrompidas e reservas de lotes, inclusive com saldo esgotado. [PR 8](https://github.com/MarcosQuintino0/QA-inteligence/pull/8).
- [x] Simular navegador encerrado, banco ou API indisponível, documento incompleto, JSON inválido, evidência ausente, sessão corrompida, interrupção, concorrência e fontes conflitantes. Verificar retomada e preservação. [PR 10](https://github.com/MarcosQuintino0/QA-inteligence/pull/10).

## Skills e histórico de resultados

- [x] Definir contratos de entrada, saída, ferramentas, limites, dados insuficientes, exemplos, ativação e não ativação para cada skill. [PR 6](https://github.com/MarcosQuintino0/QA-inteligence/pull/6).
- [x] Criar qa-qualidade, qa-arquitetura e qa-avaliar-skill para manutenção interna, com testes e fronteiras claras. Preservar a decisão sobre revisão de código dos produtos. [PR 6](https://github.com/MarcosQuintino0/QA-inteligence/pull/6).
- [x] Laboratório por skill com casos de desenvolvimento e reserva separada, verificações determinísticas e avaliação comportamental por agentes distintos. Amostras, custos, versões, modelo e repetições explícitos. [PR 11](https://github.com/MarcosQuintino0/QA-inteligence/pull/11).
- [x] Calibrar ativação ≥ 95%, seleção incorreta ≤ 5%, contrato de saída e escopo 100%, zero afirmação crítica sem fonte e zero regressão crítica. Aplicar os [critérios de descoberta](../criterios-excelencia.md) quando pertinentes. [PR 11](https://github.com/MarcosQuintino0/QA-inteligence/pull/11).
- [x] Painel HTML escuro para **todas as skills** com busca, detalhe, casos, testes, datas, evolução por métrica, amostra, origem, versão e variação em pontos percentuais somente entre amostras comparáveis. Mostrar lacunas e perdas. Nunca converter ausência de medição em zero. [PR 6](https://github.com/MarcosQuintino0/QA-inteligence/pull/6).
- [x] Disponibilizar a [conferência por guia](../engenharia/leitura-manual.md) com leitor independente em contexto limpo e realizar a [primeira leitura](../engenharia/reproducao-guias.md). Medir sucesso, tempo, dúvidas e informação ausente. Comparar com usuários humanos quando houver amostra. [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13).
- [x] Medir regressões por capacidade, com histórico de controles, ganhos e perdas, sem promover uma versão com queda crítica escondida pela média. [PR 11](https://github.com/MarcosQuintino0/QA-inteligence/pull/11).

| Skill | Resultado que importa |
| --- | --- |
| qa-investigar | Descoberta de defeitos e confirmação independente |
| qa-planejar | Regras relevantes cobertas e contraexemplos |
| qa-explorar | Diversidade e utilidade das jornadas |
| qa-impacto | Áreas afetadas corretamente identificadas |
| qa-comparar | Divergências funcionais verdadeiras |
| qa-reportar | Reprodução manual e clareza |
| qa-retestar | Distinguir correção parcial e completa |
| qa-automatizar | Estabilidade e sensibilidade dos testes gerados |
| qa-regressao | Reincidências detectadas |
| qa-revisar | Relatos frágeis identificados |
| qa-release-notes | Fidelidade às mudanças comprovadas |
| qa-metricas | Exatidão dos indicadores e denominadores |
| qa-coordenar | Distribuição de trabalho e duplicações evitadas |
| qa-inteligencia | Recuperação de evidências relevantes |
| qa-evoluir | Hipóteses testáveis e decisões justificadas |
| qa-desenvolver | Conformidade de mudanças com o fluxo |
| qa-qualidade | Interpretação correta de bloqueios |
| qa-arquitetura | Identificação de limites e dependências inadequadas |
| qa-avaliar-skill | Veredictos reproduzíveis e comparações válidas |

## Ferramentas, evidência e conhecimento

- [x] [Catálogo compartilhado](ferramentas-compartilhadas.md) com descoberta por capacidade, contratos, exemplos, versão, determinismo, recursos necessários, efeitos e métricas de uso. Consultar antes de criar ferramentas. [PR 10](https://github.com/MarcosQuintino0/QA-inteligence/pull/10).
- [x] Contrato de evidência comum. Exigir observado, esperado, origem, reprodução, registros, ambiente, versão conhecida ou explicitamente desconhecida, impacto, alternativas e limitações pertinentes. [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/pull/12).
- [x] Registrar decisões observáveis e referências desde o pedido até a conclusão. Reproduzir a sequência e identificar a primeira lacuna demonstrável sem inferir raciocínio privado. [PR 12](https://github.com/MarcosQuintino0/QA-inteligence/pull/12).
- [x] Medir início, duração, memória, processamento por tamanho, armazenamento, tokens de entrada, saída e cache, custo agregado de agentes e custo e tempo por defeito confirmado. Interpretar economia junto com qualidade. [PR 11](https://github.com/MarcosQuintino0/QA-inteligence/pull/11).
- [x] [Conhecimento por produto](conhecimento.md) com ingestão, histórico, proveniência, validade, conflitos, deduplicação, busca textual e semântica por equivalências explícitas, relações, avaliação da recuperação e aprendizado confirmado. Testar isolamento e versões. [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13).
- [x] Validar as entregas com [aprendizado](aprendizado.md), [arquitetura](arquitetura.md), [skills](skills.md) e [auditoria](auditoria.md). Registrar [utilidade e custo de manutenção](balanco.md) antes de adotar novas abstrações. [PR 13](https://github.com/MarcosQuintino0/QA-inteligence/pull/13).
