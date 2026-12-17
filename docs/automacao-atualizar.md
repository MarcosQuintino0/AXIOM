# Atualizar ferramentas locais de automação

Cada projeto de automação instala sua própria versão. Playwright, Cypress e API
têm manifestos separados. O projeto novo recebe a versão embutida 1.0.0. A
versão 1.1.0 inclui a regra de lint para expressões binárias constantes. A
versão 1.2.0 acrescenta o esquema JSON do relatório de tentativas. A origem de
cada manifesto é identificada pelo perfil, versão, contrato e uma revisão
SHA-256 das fontes oficiais embutidas. Cada arquivo também tem seu próprio
SHA-256. Mantenha os finais de linha LF de `tools/core/` e `tools/manifest.json`
no checkout.

A versão 1.3.0 do perfil API inclui [gerenciamento de massa](automacao-api-dados.md) e captura. A versão 1.4.0, exclusiva do perfil API, mantém esse ciclo e acrescenta a [fase `runner` da captura](automacao-api-captura.md#como-escrever-uma-spec). A versão 1.4.1 impede reuso da tentativa canônica entre trabalhadores no mesmo diário. `--with-data` instala 1.4.1 ao criar um projeto API. O atualizador reconhece os manifestos oficiais 1.3.0 e 1.4.0 com as revisões e os hashes originais.

- `tools/core/` contém os arquivos oficiais. Alterações da equipe no núcleo
  exigem conciliação antes da próxima promoção.
- `tools/config/` contém parâmetros locais. `tools/custom/` contém extensões
  locais. Um arquivo extra em `tools/core/` é listado na prévia e preservado.
- `tools/.qa-toolkit/` guarda o diário e a trava local, além do comprovante do
  ensaio na cópia. Preserve o diário enquanto precisar reverter uma promoção.
  Exclua essa pasta dos arquivos versionados.

## Prévia, ensaio e promoção

Use Node.js 24. Indique a raiz do projeto com `--project`. O marcador
`.qa-automation-project.json` deve identificar o nome, produto e perfil do
projeto de automação autorizado. Use um diretório existente de QA fora dos
repositórios para armazenar os artefatos. Na linha de comando, passe um plano
novo e um caminho ainda livre para a cópia.

```sh
qa automation tools preview --project ./qa-web --version 1.1.0 --plan ./artifacts/web-1.1.json
qa automation tools rehearse --project ./qa-web --plan ./artifacts/web-1.1.json --copy ./artifacts/web-1.1
qa automation tools apply --project ./qa-web --plan ./artifacts/web-1.1.json --copy ./artifacts/web-1.1
```

Para atualizar uma suíte API com 1.3.0 ou 1.4.0 instalada, use a versão 1.4.1 como destino.

```sh
qa automation tools preview --project ./qa-api --version 1.4.1 --plan ./artifacts/api-1.4.json
qa automation tools rehearse --project ./qa-api --plan ./artifacts/api-1.4.json --copy ./artifacts/api-1.4
qa automation tools apply --project ./qa-api --plan ./artifacts/api-1.4.json --copy ./artifacts/api-1.4
```

1. **Prévia.** Revise as decisões por caminho, os três hashes e os arquivos
   preservados. Nos conflitos, compare o arquivo local indicado com os
   textos oficiais de origem e destino exibidos. O resultado `blocked`
   suspende o conjunto inteiro. Confirme
   se a equipe precisa recuperar arquivos oficiais apagados, transferir
   alterações para extensões ou resolver uma colisão de nome. A prévia
   `unchanged` identifica a versão já instalada com os arquivos oficiais
   íntegros. O plano externo registra o projeto, a versão exata e a
   assinatura do inventário. A opção `--plan` é dispensável para uma
   consulta sem arquivo de saída.
2. **Ensaio.** A CLI copia a automação sem `.git`, `node_modules` e diário
   anterior. As verificações embutidas conferem a configuração oficial de
   lint, o relatório e seu ponto de extensão. Desde 1.1.0 verificam também a
   configuração da nova regra. Desde 1.2.0 conferem o esquema do relatório.
   No perfil API, conferem as funções do módulo de dados desde 1.3.0 e a
   declaração da fase `runner` na captura 1.4.0.
   Na cópia, o responsável instala as dependências e executa os controles
   exigidos pelo projeto, como `npm run check` em uma suíte gerada. Use dados
   sintéticos e um executor autorizado. Compare os efeitos das configurações
   e extensões locais com os da versão anterior. Se a suíte já usa captura,
   confira o reporter e use o conversor atualizado para revisar o rastro da
   nova fase antes de depender dela nas specs.
3. **Comprovante.** Execute os controles na cópia e guarde o resultado TAP
   e a aprovação conforme o formato abaixo. `rehearse` retorna
   `suiteChecks: pending`, os caminhos `evidence` e `approval`, a referência
   `reference`, os controles em `requiredChecks` e `runnerRequired`.
4. **Promoção.** Execute `apply` com o mesmo plano e a mesma cópia. A CLI
   verifica o comprovante, a saída TAP e o inventário de ambos os diretórios.
   Uma alteração, adição ou remoção de entrada obriga a preparar um novo
   ensaio. Guarde relatórios da execução e roteiros auxiliares na área de QA
   ou em `tools/.qa-toolkit/` na cópia. Configure o runner para usar esse
   diretório de saída quando precisar gerar arquivos. A promoção atualiza
   núcleo e manifesto em uma operação reconciliável. Repetir o `apply` com
   os mesmos artefatos retorna `unchanged`.

### Executar os controles sem invalidar a cópia

Nas novas suítes geradas, abra um terminal separado **na cópia de ensaio**.
Confirme a raiz, o código e os scripts locais antes de instalar. Use
`npm ci` com o lockfile da equipe. Se a suíte ainda não tem lockfile, use
`npm install --no-package-lock` apenas no ensaio e registre as versões
resolvidas. Prefira preparar e aprovar o lockfile antes da prévia.

```powershell
$env:QA_BASE_URL = 'http://127.0.0.1:3000'
$env:QA_REHEARSAL = '1'
Remove-Item Env:QA_CAPTURE -ErrorAction SilentlyContinue
npm run check
if ($LASTEXITCODE -ne 0) { throw 'Ensaio reprovado' }
```

A origem acima é ilustrativa. Aponte para o laboratório local autorizado.
O modo de ensaio envia os relatórios JSON ou XML e os artefatos do executor
para `tools/.qa-toolkit/test-results/`. Ele não gera provas de cobertura.
Guarde o relatório antes de outra execução. Feche o terminal do ensaio
para não manter essa configuração na suíte normal. Em projetos antigos ou
adotados, confira se o runner aceita esse redirecionamento. Se não aceitar,
prepare e revise a configuração no projeto de QA antes de gerar outro plano.
Nunca apague alterações inesperadas para forçar a aprovação.

### Comprovante de compatibilidade

Use um adaptador de testes do próprio QA para emitir TAP 13 a partir dos
resultados dos comandos reais. Com `node:test`, um adaptador de testes
de nível superior pode ser executado na cópia com
`node --test --test-isolation=none --test-reporter=tap`. Cada teste precisa
falhar se o controle correspondente falhar. Guarde também os relatórios
originais e a saída dos comandos como apoio à revisão.

| Prefixo do teste em TAP | O que verificar |
| --- | --- |
| `lint:` | A configuração usada na cópia aceita uma entrada válida e aponta a infração esperada em uma entrada sintética inválida. |
| `report:` | O relatório gerado na cópia preserva as tentativas e os resultados esperados. |
| `schema:` | De 1.2.0 em diante, o novo esquema aceita um relatório válido e rejeita exemplos inválidos. |
| `extensions:` | Se houver arquivos locais em `tools/config/` ou `tools/custom/`, exercite a configuração e as extensões efetivamente usadas pela equipe. |
| `runner:` | No executor autorizado, as verificações obrigatórias da suíte revisada foram executadas e passaram. |

Grave o TAP no caminho `evidence`. Inclua o comentário `# qa-rehearsal ID`
com o valor de `reference.id`, depois do cabeçalho `TAP version 13`. Os
resultados usam nomes como `ok 1 - lint: regra aplicada na configuração do projeto`
e um plano `1..N`. O comprovante exige resultados de nível superior em
sequência, sem falhas, cancelamentos, testes ignorados ou marcados como TODO.

Grave o arquivo JSON no caminho `approval` com este formato, copiando
`reference` por inteiro da saída do ensaio e preenchendo o comando e o
SHA-256 dos bytes finais do TAP. `exitCode` deve ser o código real do processo
que produziu o TAP.

```json
{
  "schema": 1,
  "reference": {},
  "evidence": {
    "command": "node --test --test-isolation=none --test-reporter=tap verificar.mjs",
    "exitCode": 0,
    "sha256": "SHA-256 do arquivo TAP"
  },
  "runner": { "status": "passed" }
}
```

Numa suíte adotada, quando seus testes dependem de serviços sem autorização,
registre `runner` com `{"status":"pending","reason":"motivo concreto"}`.
Os demais controles de compatibilidade local continuam exigidos. O `apply`
informa `verifiedChecks` e o estado do `runner`. Um runner pendente
limita a conclusão à compatibilidade local e à preservação dos arquivos.

A CLI verifica a integridade e os resultados declarados no TAP. A equipe
revisa o adaptador, os comandos e a cobertura das verificações. A execução
de scripts da equipe e a instalação de dependências são operações explícitas
do responsável pelo ensaio. Comprovantes anteriores a esse formato exigem
um novo ensaio em cópia nova.

A área de automação, os artefatos e os testes do ensaio devem estar
autorizados para a missão. Preserve os fontes do produto em somente leitura.
Em projetos existentes sem base verificável, a prévia trata os arquivos como
locais e bloqueia a promoção. Recupere um manifesto correspondente a uma
versão oficial comprovada antes de atualizar. Para adoção inicial,
use `qa automation adopt WORKSPACE SOURCE PROFILE NAME PRODUCT`. Confira
a revisão de origem e os caminhos novos na prévia. Repita o comando com o
fingerprint retornado para preparar uma cópia nova com a base 1.0.0.
A prévia bloqueia a adoção quando um caminho oficial já está ocupado.
Depois de revisar a cópia, use-a em `--project` para preparar uma atualização.
A aprovação para atualizar é independente de autorização para commit ou push.

## Personalizar o relatório

O helper `automationReport(tentativas, opções)` em `tools/core/report.ts`
aceita `label` e uma função opcional `customizeLabel(label, profile)`. Leia o
rótulo da sua configuração em `tools/config/` e passe a função definida em
`tools/custom/` quando montar o relatório. A extensão altera o rótulo e mantém
IDs, tentativas, resultados e perfil. O ensaio verifica esse ponto de extensão
com valores de exemplo. Exercite suas personalizações nos testes da equipe.

## Recuperar e reverter

```sh
qa automation tools recover --project ./qa-web
qa automation tools rollback --project ./qa-web
```

Use `recover` se houver uma operação pendente. O diário registra o conjunto
antes da primeira escrita. A recuperação volta ao estado anterior à operação
interrompida quando o conteúdo ainda corresponde a um dos estados conhecidos.
Após recuperar, gere uma nova prévia se o estado revisado tiver mudado.

Use `rollback` para desfazer a última promoção concluída. A CLI verifica
todos os caminhos alterados antes de restaurar o estado anterior e seu
manifesto. Uma edição posterior em caminho afetado interrompe a reversão
para conciliação. Preserve e analise a edição em uma cópia antes de repetir
a operação. Execute novamente os controles obrigatórios da suíte revertida.
Para voltar de 1.4.0 a 1.3.0, utilize `rollback --project ./qa-api` com o
diário da promoção. Revise as specs que usam `capture.phase('runner', ...)`
antes da reversão: essa fase está disponível a partir da 1.4.0.

Os comandos serializam operações concorrentes do próprio atualizador.
Finalize edições e processos de geração locais antes de executar `apply`,
`rollback` ou `recover`. O inventário recusa links no conteúdo da suíte para
evitar copiar caminhos externos.

O núcleo inclui seu próprio `tools/core/package.json` privado para carregar
o relatório como módulo ES mesmo em uma suíte CommonJS. O arquivo fica
local, sem publicação no npm nem mudança no tipo de módulo da suíte.
Consulte os [resultados de atualização](../evals/results/automacao-20261215.md)
para o teste em cópias de quatro repositórios públicos e os limites da medição.
