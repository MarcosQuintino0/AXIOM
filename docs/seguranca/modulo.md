# Módulo de segurança

O módulo de segurança reúne, em uma skill, a revisão do código, a confirmação por provas seguras e um relatório que uma pessoa não técnica entende. Ele obedece às [regras de engajamento](escopo.md) e é medido pela [régua de excelência](excelencia.md).

## Como usar

Um agente (Claude ou Codex) ou uma pessoa segue a skill [qa-seguranca](../../skills/qa-seguranca/SKILL.md). As etapas da CLI são:

```sh
qa seguranca validar --missao missao.json
qa seguranca varrer --missao missao.json
qa seguranca mapa --missao missao.json
qa seguranca triagem --missao missao.json
qa seguranca rajada --missao missao.json --pedido pedido.json
qa seguranca navegador --missao missao.json --roteiro roteiro.json
qa seguranca relatorio --missao missao.json --achados achados.json
```

| Etapa       | O que faz                                                                                                                                                                                                                                                                                                                                     | Artefato em `.qa/seguranca/<alvo>/`                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `validar`   | Recusa missão sem autorização válida antes de qualquer execução.                                                                                                                                                                                                                                                                              | `missao-validada.json`                              |
| `mapa`      | Lê o código sem rede e ordena arquivos, rotas, pontos sensíveis, segredos e dependências por risco.                                                                                                                                                                                                                                           | `mapa.md`, `mapa.json`                              |
| `varrer`    | Roda os scanners em contêineres e depois a triagem. Aceita `--ferramentas semgrep,gitleaks` e `--baixar-imagens`. O nuclei é lento e só roda quando pedido com `--ferramentas nuclei`.                                                                                                                                                        | `ferramentas/`, `execucoes.json`, `candidatos.json` |
| `triagem`   | Normaliza de novo as saídas já gravadas.                                                                                                                                                                                                                                                                                                      | `candidatos.json`                                   |
| `navegador` | Roda um roteiro (`--roteiro r.json`) em Chromium sem cabeça. Toda requisição passa por uma guarda: dentro do escopo segue, o resto é abortado e listado (redirecionamento aberto sem tocar o host de fora). Registra URL final, diálogos JS (prova de XSS com marcador inofensivo), erros de console e captura opcional. `passivo` só navega. | `navegador.png`                                     |
| `rajada`    | Libera cópias simultâneas de um pedido para provar corrida (limites na seção abaixo).                                                                                                                                                                                                                                                         | `rajadas.jsonl`                                     |
| `relatorio` | Completa o `achados.json` compacto, valida, confere as provas e gera o HTML.                                                                                                                                                                                                                                                                  | `relatorio.html`                                    |

A [missão](../../skills/qa-seguranca/references/missao.md) fica fora dos fontes do alvo. Os comandos imprimem apenas um resumo curto. O agente lê `mapa.md` e `candidatos.json`, nunca a saída bruta das ferramentas.

## Arquitetura

- `src/contracts/security.ts`: tipos e validadores da missão, dos achados e dos candidatos. Todos os erros de um arquivo saem juntos.
- `src/modules/security/scope.ts`: política de autorização. `assertMission`, `assertInScope` e `assertToolAllowed` são chamadas antes de cada ferramenta.
- `src/modules/security/surface/`: mapa determinístico da superfície, que economiza leitura. Cobre Express, Fastify, Nest, Next, Flask, FastAPI, Django, Spring, Go, Laravel, Rails, ASP.NET e GraphQL, além de padrões genéricos de pontos sensíveis.
- `src/tools/security/`: planos dos contêineres (semgrep, gitleaks, trivy, ZAP, nuclei, nmap) com imagem fixada por digest, fontes somente leitura e contêineres com prefixo `qa-sec-`. Sobrescreva uma imagem com `QA_SEC_IMAGE_<FERRAMENTA>`.
- `src/modules/security/runner.ts`: executa as ferramentas estáticas em paralelo e as de rede em sequência, para respeitar o limite de requisições. Sem Docker ou sem a imagem, registra a ferramenta como indisponível e segue.
- `src/modules/security/normalize/` e `triage.ts`: transformam a saída das ferramentas em candidatos, agrupam duplicatas e dependências, juntam cabeçalhos e descartam ruído com o motivo.
- `src/modules/security/report/`: gera o HTML autocontido, sem JavaScript nem recurso externo, com escape de todo conteúdo. Uma biblioteca de textos por classe de falha (CWE) completa o que o agente não escreveu.
- `src/modules/security/poc.ts`: recusa provas com endereço fora do escopo, comandos destrutivos ou laços de carga.

## O que o agente escreve

Somente o que é específico de cada falha: título, gravidade, resumo, impacto, evidência, passos curtos e correção. Categoria OWASP, explicação geral, restauração, glossário e o apêndice técnico vêm da biblioteca da CLI. Veja o [formato](../../skills/qa-seguranca-relatorio/references/achados.md).

## Limites conhecidos

Os scanners complementam a leitura do código. Eles não encontram falhas de regra de negócio, de estado ou de autorização por objeto. O mapa usa padrões e pode errar rotas montadas dinamicamente. A varredura de ZAP e nuclei usa modelos restritos para caber no limite de tempo e de requisições.

## Salvaguardas da execução

- Cada alvo que um contêiner recebe (`urls_container` ou o gateway do anfitrião) precisa mapear para a URL de `urls` na mesma posição e passa pela mesma guarda de escopo. Endereços de metadados e link-local são sempre recusados.
- `rede_docker` precisa ser uma rede de laboratório existente; `host`, `none`, `bridge` e `container:` são recusados.
- A pasta de evidências fica dentro da pasta de trabalho e nunca dentro de uma fonte. Fontes na raiz ou na pasta pessoal são recusadas.
- `exclusoes` valem para o ZAP (regras globais de exclusão). O nuclei não filtra caminhos e por isso não roda quando há exclusão de caminho.
- Os contêineres rodam sem capacidades, sem puxar imagens e com as fontes somente leitura. Cada `varrer` apaga as saídas antigas e sempre grava `execucoes.json`.
- Sondas manuais e `varrer` em segundo plano também devem respeitar `limite_req_s` e `exclusoes`. O limite é aplicado pela CLI ao nuclei (`-rate-limit`) e ao nmap (`--max-rate`); o ZAP roda com a configuração baseline fixa e só recebe as exclusões. O nuclei não roda com exclusão de caminho nem com `limite_req_s` menor que 1. `exclusoes` precisa ser `/caminho` ou uma URL completa.
- Contêineres: `--cap-drop ALL`, `--pull never`, fontes somente leitura. Não usamos `--read-only` nem `--user` porque as imagens dos scanners gravam em `$HOME` e em diretórios temporários e são fixadas por digest; o isolamento de rede e o escopo da missão são a fronteira.
- A guarda de provas usa lista permitida (veja "Modelo de ameaça"). `preparacao` também passa por ela, mas é código executado por quem lê o relatório.
- Provas de conceito: o alvo da requisição precisa estar no escopo (URLs em corpo, cabeçalho e parâmetro são dados). Comandos com credencial literal, conexões diretas (`nc`, `ssh`) e `| sh` são recusados. Todos os campos descritivos do relatório têm segredos mascarados; comandos e `preparacao` ficam intactos para poderem ser executados.

## Rajada sincronizada

`qa seguranca rajada --missao missao.json --pedido pedido.json [--n 20]` libera cópias de um mesmo pedido ao mesmo tempo. O limite vem da missão: `passivo` recusa, `seguro` permite até 5 leituras, `ativo` permite até `rajada_max` (padrão 20, máximo 50) e é o único que aceita POST, PUT, PATCH e DELETE (fora do loopback também exige `permite_ativo`). Pedir mais que o limite é erro, não é reduzido em silêncio. Cada rajada é registrada em `rajadas.jsonl` na pasta de evidências. O pedido lê do ambiente só as variáveis listadas em `variaveis` (além de `BASE`). O relatório mostra, para cada passo de rajada, um script Node equivalente que dispensa a CLI e imprime um histograma compacto de status e dos campos JSON pedidos. O arquivo de pedido tem `method`, `url`, `headers`, `body`, `n` e `campos`; `{i}` vira o número do pedido e `$NOME` vem de variáveis exportadas. Cada URL passa pela guarda de escopo. O campo opcional `variaveis` do pedido lista as variáveis lidas do ambiente. Use-a como prova de corrida e só descarte uma hipótese de corrida depois de 3 rajadas no limite da missão.

`varrer` grava um resumo em `varrer-resumo.txt` na pasta de evidências, além de imprimi-lo no fim. Um serviço usado em `urls_container` precisa ser um contêiner realmente conectado à `rede_docker`.

## Modelo de ameaça

A guarda de provas existe para evitar erros e impedir que provas inseguras cheguem a quem lê o relatório. Ela não é uma sandbox contra um operador malicioso: quem controla o `achados.json` e a máquina pode fazer o que quiser fora da CLI. A fronteira real é o isolamento de rede do laboratório mais o escopo da missão (URLs, exclusões, janela e intensidade).

- Cada comando simples (depois de separar `;`, `&&`, `||`, `|` e analisar `$()` e crases) precisa começar por um programa permitido: `curl`/`curl.exe`, Invoke-WebRequest/RestMethod, utilitários de texto (echo, printf, grep, sed, awk, jq, cut, tr, head, tail, sort, uniq, wc, cat, base64, sha256sum, openssl dgst/base64, date, seq, sleep, test), atribuições, `cd` para as fontes, `node`/`python3` apenas com arquivos declarados e `qa seguranca rajada|navegador`. O resto é recusado com uma dica (`bash -c`, `sh`, `eval`, `source`, heredoc, `wget`, `git`, `ssh`, `nc`, `dig`, `pip`/`npm`, `perl`/`ruby`/`php`, interpretadores com `-c`/`-e`).
- As opções do curl também são uma lista permitida. São recusadas `--connect-to`, `--resolve`, proxy, `--unix-socket`, `--url`, `-K`, `-u`, `-T` e leituras `@arquivo` fora de `arquivos`. `-L` exige `--max-redirs 0`. `-o` e redirecionamentos `>`, `>>` só para caminhos relativos simples.
- Scripts declarados em `arquivos` só podem obter alvos de variáveis de ambiente, sem URL fora da missão, sem `child_process`, `subprocess`, `os.system`, `eval` ou `exec`, e `fetch` exige `redirect: 'manual'`.
- Provas que mudam dados exigem `poc.restauracao` (ou `sem_alteracao_persistente` com o motivo).
- Rajada e navegador seguem as mesmas regras na CLI, na validação e nos scripts portáteis do relatório: `passivo` recusa rajadas e só navega; `seguro` permite até 5 leituras; `ativo` até `rajada_max`. O script de rajada recusa `n` acima do limite embutido, não segue redirecionamentos, tem tempo limite e lê só as variáveis declaradas.
- Limites conhecidos: nomes que resolvem por DNS para fora do escopo não são verificados, e a análise de texto livre continua heurística.
