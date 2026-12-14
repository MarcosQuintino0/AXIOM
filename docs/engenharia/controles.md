# Como decidir se uma mudança está pronta

Use Node 24 e `npm ci`. A suíte requer Chromium. Confira a
[preparação do ambiente](padroes.md) antes de testar.

| Momento | Comando | O que verifica |
| --- | --- | --- |
| Durante a edição | `npm run typecheck` e `npm run lint:integrity` | Tipos, rascunhos e integridade básica dos testes |
| Antes do commit | `npm run quality` | Perfil `static` com todos os controles estáticos e catálogo |
| Antes do PR | `npm run check` | Perfil `check` com verificações estáticas, build e suíte |
| Repetição da suíte | `npm run gates:test` | Perfil `test` com build e suíte |
| Candidata | `npm run gates:release` | Perfil `release` com todos os controles anteriores e o exemplo |

Abra `artifacts/engineering/gates-static.html` ou troque `static` pelo nome
do perfil. O JSON de mesmo nome contém hora UTC, comando, duração, código
de saída, estado e avisos. A saída detalhada de um erro fica no terminal ou
no log daquele trabalho da CI. O perfil local cobre o sistema atual. Para
integrar, confira também a [política de revisão](../governanca/qualidade.md).

## Como ler o resultado

- **Obrigatório**. Corrija a primeira falha, rode de novo o comando da linha
  e depois o perfil completo. Uma verificação ausente ou duplicada bloqueia
  a decisão. O [teste de integridade](integridade.md) recusa rascunhos e
  testes desativados. A [instalação do pacote](../../tests/contracts/consumer-install.test.ts)
  usa um consumidor temporário e o cache do npm após `npm ci`.
- **Manutenção obrigatória**. Execute `npm run inspect:maintainability`.
  Cada aviso bloqueia o perfil até a correção. O comando retorna 1 se houver
  diagnósticos. Um analisador indisponível também bloqueia a decisão.
  Consulte o [tratamento dos 122 avisos](manutencao.md).
- **Informação**. O [mapa](mapa-dependencias.md) mostra os consumidores que
  merecem análise. Seu conteúdo orienta a revisão. A falha na geração é
  um erro de execução. Nenhuma média compensa uma verificação obrigatória.

## Proteção dos controles

Antes de alterar uma regra, confira o [guia de manutenção por agentes](consolidacao.md).
O controle `npm run lint:policy` verifica os limites mínimos e lista os arquivos
que exigem revisão. Os relatórios JSON dos perfis incluem a revisão do checkout
e a base explícita, quando fornecida. Uma troca de revisão interrompe o perfil.
Para resultados reproduzíveis use um checkout limpo.

## Diagnósticos de manutenção

A configuração do Knip declara entradas carregadas por caminho e páginas
compiladas no navegador. Arquivos e dependências sem uso bloqueiam a mudança.
Exportações e tipos aparentemente sem uso exigem verificar consumidores
externos, fachadas de compatibilidade e contratos públicos antes de remover.
Ao adicionar uma entrada dinâmica, inclua-a em `knip.json` com um teste que
demonstre seu uso em execução.

SonarJS sinaliza complexidade cognitiva acima de 12. Também há alertas para
mais de quatro parâmetros, TODO sem referência e conversões de tipo sem
explicação. Prefira validar o dado. Se o tipo vier de um contrato verificado
em outro ponto, explique em inglês com `// Type rationale: ...` junto à
conversão. O controle detecta a presença do texto. A revisão avalia se faz
sentido. Blocos `catch` vazios em `src` e `scripts` bloqueiam a mudança.

Em PRs o trabalho Linux fornece a [cobertura diferencial](cobertura.md)
com `npm run coverage` e aplica `npm run coverage:diff -- --strict`.
Confira as linhas descobertas e as lacunas de medição.
Os relatórios de engenharia ficam nos artefatos da CI por 30 dias. A criação
de uma candidata local não autoriza publicar a versão na main.
