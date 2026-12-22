# Investigation Intelligence

[Visão](../VISION.md) · [Estratégia](../STRATEGY.md) · [Medição da consulta](../evals/results/contexto-lote.md)

## Objetivo permanente

Ajudar o QA a descobrir e comprovar pelo menos os mesmos defeitos funcionais que a mesma IA com um excelente prompt profissional, notas e scripts. Aprender com as correções válidas de cada produto para reduzir, ao longo dos chamados, o trabalho humano, o tempo, os tokens e o custo. Nenhuma economia justifica perder qualidade.

- **Descoberta e precisão.** Comparar as causas individualmente, inclusive as críticas. Um novo achado não compensa outro perdido. Conferir a regra, o efeito observado e a reprodução independente. Explicitar o que ficou inconclusivo.
- **Aprendizado entre sessões.** Revalidar a fonte, o escopo autorizado e a vigência de uma correção antes de reutilizá-la. Se o QA explicar que uma cobrança é prevista no cancelamento parcial, verificar também se a exceção foi aplicada indevidamente ao cancelamento total. Deixar de testar não demonstra aprendizado.
- **Eficiência das ferramentas.** Medir quanto trabalho uma consulta ou operação evita na investigação completa, incluindo preparação, chamadas adicionais, manutenção e revisão. Uma resposta mais rápida só beneficia quem investiga se a operação for pertinente e a evidência continuar confiável.

O [ADR 0057](arquitetura/decisoes/0057-objetivo-investigacao.md) registra essa prioridade. O [placar de dez entregas](engenharia/valor-investigacao.md) e os [critérios de excelência](criterios-excelencia.md) distinguem uma melhoria local de uma vantagem demonstrada em produtos independentes.

## Responsabilidades

| Quem atua | Exemplo ao investigar o cancelamento de uma compra |
| --- | --- |
| Profissional e IA | Definem o resultado esperado e escolhem cancelar antes e depois da cobrança. |
| Investigation Intelligence | Localiza a regra, executa os caminhos permitidos, confere o saldo após reabrir e registra o desvio com o controle. |
| Conhecimento e evidências compartilhados | Conservam a origem da regra e o roteiro. Em outra versão, conferem produto, autorização e validade após o novo plano. |
| Revisão e automação | Um revisor reproduz a divergência. O caso confirmado pode motivar uma regressão em outra etapa. |

## Como escolher a ferramenta

No Claude Code ou no Codex com uma missão local preparada, o operador pode [conectar o cliente à missão](cliente-investigacao.md). A IA escolhe a operação e o servidor reutiliza a conexão automaticamente. Consulte `qa tool-usage` para verificar quais operações chegaram à missão.

| Necessidade | Recurso e limite |
| --- | --- |
| Ainda não sei o nome da regra | `qa context "saldo após cancelar" 5000` ordena trechos por relevância. Uma regra pode ter ficado fora dos primeiros resultados. |
| Conheço várias chaves exatas | `qa context --batch termos.json` localiza as linhas. Se já houver um filtro simples confiável para essas fontes, confira o custo antes de trocá-lo. |
| Preciso das exceções da regra | `qa read manual.md 20` abre a partir da linha 20. Inclua as linhas anteriores ao resultado na leitura. |
| Preciso relacionar mudanças e consumidores | [Grafo, previsão e diagnóstico](inteligencia.md) e `impact` ajudam a selecionar o que conferir. |
| Preciso observar um efeito | [Exploração](exploracao.md), `run`, `replay` e [comparação entre versões](comparacao.md) dependem de autorização e de condições de teste equivalentes. |
| Quero retomar uma investigação | [Continuidade](continuidade-investigacao.md) traz pistas após a escolha dos caminhos. Revalide a regra na entrega atual. |

### Conferir o que ficou fora do trecho

Se `qa context` indicar `"clipped":{"resumeLine":7}` em `manual.md`, use `qa read manual.md 7`. A linha indicada pode ter aparecido parcialmente. A pista também pode apontar para o início de uma janela ausente logo depois do trecho. Ela só ocupa espaço livre. Mesmo sem aviso, procure exceções antes e depois da regra. Cada leitura tem limite de 120 linhas e 12.000 caracteres.

### Conferir o que mudou ao reabrir

Imagine duas leituras de uma lista de compras na mesma execução. O passo 1 mostra os valores salvos e o passo 3 volta a consultar a lista após reabertura. Para localizar as alterações, use `qa evidence E1 delta:1:3`.

```json
{"id":"E1","from":1,"to":3,"changes":[{"path":["body",4,"total"],"before":120,"after":150}]}
```

O total da quinta posição passou de 120 para 150. Confira se é a mesma compra com `qa evidence E1 1` e `qa evidence E1 3`. Uma nova ordenação pode colocar outra compra nessa posição. Para concluir que há defeito, confira também a regra de preço e o controle.

- Os números dos passos são positivos e distintos. A ordem na consulta define o sentido. A comparação cobre somente `value` de cada observação verificada. Para confrontar versões, consulte [compare](comparacao.md).
- Cada elemento de `path` é uma chave ou índice numérico a partir de zero. Se faltar `before`, o campo surgiu. Se faltar `after`, desapareceu. Um valor `null` está presente. O caminho vazio indica o valor inteiro.
- A ferramenta pode mostrar um objeto inteiro por mudança na ordem das chaves ou ao atingir 100 níveis. Acima de 200 diferenças, devolve os dois valores inteiros. O retorno pode ser grande.
- Uma lista vazia indica que os valores lidos coincidiram. Uma cobrança indevida que já estava presente no primeiro passo exige conferir o original. Para descoberta aberta, leia a evidência e investigue também o que não mudou.

[Medição, controles e limites](../evals/results/contexto-verificavel.md)

### Busca literal em lote

Crie `termos.json` na área de QA. Declare os caminhos autorizados em `documents` e `sources` da missão.

```json
{"terms":["prazoEstorno","saldoDisponivel"]}
```

```sh
qa context --batch termos.json
```

```json
{
  "complete": false,
  "files": [
    {"path":"manual.md","kind":"document","hits":[{"line":24,"text":"prazoEstorno = 5 dias úteis"}]}
  ],
  "gaps": ["source-unavailable"]
}
```

Nesse exemplo, há uma regra para investigar. Uma fonte ficou indisponível. Recupere a fonte autorizada ou registre a dúvida sobre `saldoDisponivel`. Mesmo com `complete` verdadeiro, a ausência só vale para o texto exato nas fontes consultadas. Uma regra pode ter outro nome ou estar fora da missão. Sempre confira condições, versão e comportamento observado.

- Arquivo JSON local de até 16 KiB com apenas `terms`. De 1 a 16 textos distintos de até 100 unidades UTF-16 cada, sem espaços nas pontas, controles ou conteúdo detectado como sensível. A busca diferencia maiúsculas e procura partes de uma linha, sem expressões regulares.
- Primeiro `documents`, depois `sources`, na ordem declarada. Contam os primeiros 80 caminhos válidos distintos, inclusive arquivos indisponíveis. Cada arquivo UTF-8 pode ter até 256 KiB. A classificação pode ser `document`, `source` ou `test`. A numeração começa em 1.
- Até 200 linhas de até 360 unidades UTF-16 cada e 24 mil unidades no JSON. Para `hit-limit` ou `response-limit`, reduza os termos. Para `line-too-long`, confira o trecho autorizado. Linhas alteradas pela proteção são omitidas. Um marcador de proteção também sinaliza `source-redacted`. Se a numeração mudar, o arquivo inteiro fica de fora com `source-lines-changed`.
- Para `source-limit`, reveja o conjunto de fontes autorizadas. Para `no-sources`, `source-path-invalid` ou `source-unavailable`, confira declarações e disponibilidade. A CLI rejeita listas inválidas na entrada da missão. O módulo também sinaliza `source-list-invalid` se chamado diretamente. Consulte a [decisão 0053](arquitetura/decisoes/0053-consulta-literal.md).

### Vários lotes na mesma missão

Se o cliente já sabe quais chaves procurar e vai repetir a busca na mesma pasta, inicie uma vez `qa context --batch --stdin`. Envie JSON em UTF-8, um pedido por linha. A primeira forma usa um arquivo local. A segunda envia a lista diretamente e permite trocar as chaves sem criar arquivos.

```jsonl
{"batch":"termos.json"}
{"batch":{"terms":["saldoDisponivel","prazoEstorno"]}}
```

Aguarde uma linha JSON por pedido, na mesma ordem. Sucesso tem os mesmos campos de uma busca avulsa. Confira `complete` e `gaps` antes de concluir ausência. Uma linha com `error` representa falha, mesmo que a próxima dê certo. Se houver `Session busy`, aguarde a liberação da missão. Confira a missão e a entrada local se houver `Batch request failed`. Nunca copie segredos para a lista.

Cada pedido admite até 4.096 bytes sem a quebra de linha. Use um arquivo de termos quando necessário. Linhas vazias, inválidas ou longas demais recebem um erro e contam no limite do processo. Na linha 1.001, o processo responde com erro e encerra. Feche a entrada ao terminar. O código de saída é 1 se algum pedido falhou e 0 se todos foram atendidos. A combinação sem as três palavras exatas não ativa o fluxo.

O processo confere novamente a missão e lê as fontes a cada consulta. Mudanças de missão exigem nova pasta. Limites de fontes e registros de tentativas permanecem. Um processo só atende uma pasta, sem serviço permanente ou cache de conteúdo. Veja a [decisão 0055](arquitetura/decisoes/0055-consulta-sequencial.md) e os [tempos medidos](../evals/results/fluxo-investigacao.md).

## Metas e próximos testes

O [piloto de 22/12](../evals/results/fluxo-investigacao.md) separa dez critérios de investigação e custo dos indicadores de latência da consulta. Ele mede um recorte da skill em simuladores. Não substitui o placar abaixo nem comprova o ganho do pacote completo.

O [placar de dez entregas](engenharia/valor-investigacao.md) acompanha o progresso em doze metas. Exige pelo menos onze e preserva as exigências de qualidade. A [rodada de descoberta e memória](../evals/results/valor-acumulado.md) registra as comparações e os limites dessa avaliação.

1. Compare ao mesmo modelo com um pedido profissional e ao melhor controle completo com notas ou scripts. Preserve cada achado crítico e procure qualquer perda de defeito distinto ou aumento de falsos positivos. Separe exploração livre de diagnóstico com caminhos fixados. Para generalizar, aplique os [critérios de excelência](criterios-excelencia.md).
2. A meta extraordinária do [estudo de consulta](../evals/results/contexto-lote.md) exige pelo menos 80% de redução em **cada** indicador de tempo total, tokens e custo estimado frente ao controle completo mais competitivo, preservando os achados. Relate separadamente consultas, volume e tempo por etapa. Evite médias entre unidades diferentes.
3. Para o placar de valor acumulado, use dez entregas sucessivas com versões identificadas e confira o equilíbrio até a quinta. Compare primeira missão, segunda e total, incluindo cadastro, atualização das notas, provisionamento, revisão e nova execução. Teste como hipótese uma redução de 20% do trabalho humano acumulado sem perda de qualidade.
4. Na trilha humana, distribua casos equivalentes inéditos entre profissionais com e sem a ferramenta. Alterne a ordem sem repetir a resposta para a mesma pessoa. Cronometre trabalho ativo e espera. Registre experiência prévia e revisão independente por causa. A medição humana continua pendente.

## Pedidos sequenciais

Para integrar um cliente que faz várias consultas ou experimentos na mesma missão, mantenha um processo local por canal. O cliente abre cada canal quando precisar dele, envia um objeto JSON por linha em UTF-8, aguarda uma linha de resposta e só então envia a próxima. Encerre a entrada e confira o código de saída ao concluir. Uma única chamada avulsa continua válida. O adaptador do cliente precisa usar o canal para obter o ganho. O kit não intercepta chamadas de outros programas.

### Consultas

Execute `qa --root PASTA sources --stdin`. O formato do pedido seleciona a estratégia. O cliente não precisa criar um arquivo de termos. Exemplo de três linhas independentes.

```jsonl
{"file":"manual.md","line":20}
{"terms":["prazoEstorno","saldoDisponivel"]}
{"query":"exceções ao estorno de frete"}
```

A primeira operação equivale a `read` e devolve uma string JSON numerada. A linha inicial é opcional e começa em 1. A segunda aplica a busca literal em lote sobre as fontes declaradas. Observe os limites de 16 termos e 80 fontes e os campos `complete` e `gaps`. A terceira preserva a busca por relevância de `context`, incluindo a configuração de integrações e as permissões da missão. Não use a palavra reservada `--batch` como pergunta. Uma consulta por relevância não prova a ausência de uma regra.

Não misture campos de operações diferentes. Pedidos malformados ou rejeitados retornam um objeto com `error`. A consulta seguinte continua disponível, mas o código final será 1 se houve alguma falha. O protocolo anterior `context --batch --stdin` permanece restrito a lotes.

### Experimentos

Em `qa --root PASTA experiments --stdin`, envie uma das formas abaixo. Aguarde a primeira resposta e só peça a repetição se o identificador for o esperado, a missão permitir a operação e os dados estiverem em estado adequado.

```jsonl
{"run":"planos/estorno.json"}
{"replay":"E1"}
```

O plano é um arquivo JSON regular de até 1 MiB relativo à raiz da missão, fora de `.qa`, sem links. O resultado obedece ao formato da missão. Cada roteiro abre novo navegador, preserva a preparação da página, coleta de evidências e contabilização. Uma asserção falha mantém o resultado funcional. Uma falha técnica ou pedido inválido encerra o canal com erro e código 1. Se a comunicação for interrompida, confira estado, recibos e efeitos antes de decidir como prosseguir. Não há repetição automática. Navegador novo não restaura o banco da aplicação.

### Limites do transporte

Cada canal admite até mil pedidos de 4.096 bytes por linha. As cotas da missão continuam valendo. A cada operação a CLI recupera a missão e o estado sob a trava de sessão e confere a identidade vinculada ao canal. Não compartilhe processos entre missões. Feche o canal ao mudar produto, origem ou autorização. Consulte a [decisão de arquitetura](arquitetura/decisoes/0058-canais-investigacao.md).

## Reuso e retirada

Na referência `4b55a2b`, os contratos de capacidades declaram dez consumidores para `product-map`, seis para `knowledge:local`, cinco para `impact` e dois para `context`. O protocolo da investigação também cita ferramentas de leitura e análise associadas a outras skills. Automação compartilha conhecimento. A regressão possui interface de pacote mesmo sem menção direta nos contratos de skills.

Esses vínculos mostram dependências potenciais. Para propor uma retirada, verifique contratos, chamadas internas, API pública, exemplos, uso observado e substituição compatível. Nenhuma ferramenta foi retirada nesta rodada.
