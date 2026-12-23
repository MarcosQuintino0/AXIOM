import { authoringFiles, proofFiles } from '../api/authoring/index.js'
import { PORTUGUESE_API } from './helper-path.js'

const labOrigin = `/** Lê a origem do laboratório local antes de o executor fazer qualquer chamada. */
export function labBaseUrl(): string {
  const configurada = process.env.QA_BASE_URL
  if (!configurada) throw new Error('Defina QA_BASE_URL com a origem do laboratório autorizado')
  const url = new URL(configurada)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const http = ['http:', 'https:'].includes(url.protocol)
  const somenteOrigem = url.pathname === '/' && !url.search && !url.hash
  if (!local || !http || !somenteOrigem || url.username || url.password) {
    throw new Error('QA_BASE_URL deve ser uma origem HTTP(S) local, sem credenciais')
  }
  return url.origin
}
`

const responseField = `/** Lê apenas campos que existem na resposta JSON. Um campo ausente devolve undefined. */
export function campoDaResposta(corpo: unknown, caminho: readonly string[]): unknown {
  let campo = corpo
  for (const chave of caminho) {
    if (campo === null || typeof campo !== 'object' || !Object.hasOwn(campo, chave)) return undefined
    campo = (campo as Record<string, unknown>)[chave]
  }
  return campo
}
`

const structure = `
## Organização

| Pasta | Conteúdo |
| --- | --- |
| \`tests/<domínio>/\` | Specs, uma por comportamento. O valor esperado fica visível na spec. |
| \`src/clientes/\` | Chamadas HTTP, sem regra de negócio. |
| \`src/suporte/\` | Captura e apoio às comparações. |
| \`docs/\` | Documentação da API e dos testes, com as regras em \`docs/REGRAS.md\`. |

Escreva nomes, comentários e mensagens em português. Mantenha rotas, chaves JSON
e valores enviados como a API define. Guarde análises e pareceres de trabalho na
área de QA, fora desta suíte.
`

const authoringGuide = `
## Escrever specs diretamente

Importe \`test\` de \`src/suporte/teste.ts\`. A fixture \`conferir\` compara vários
campos de uma resposta e registra cada um na captura. Use \`src/suporte/efeitos.ts\`
para consultar o registro antes e depois de uma operação e
\`src/suporte/exposicao.ts\` para procurar detalhes internos em respostas de erro.
Antes de executar, fixe QA_ORGANIZATION, QA_ENVIRONMENT, QA_TEST_REVISION,
QA_DELIVERY e QA_RUN. Configure QA_API_CAPTURE_REPORT com o nome de um arquivo JSON
novo em pasta existente dentro da suíte. Sem esse caminho não há captura. Evite
sobrescrever a lista de reporters na linha de comando.

## Preparar e restaurar dados

Para criar massa use \`tools/core/api-data-index.ts\` com configuração em
\`tools/config/\` e adaptador revisado em \`tools/custom/\`. A presença dos
arquivos não autoriza SQL nem efetua limpeza por si. Registre intenção,
finalize em falha e exija observação externa da restauração.
`

/** Describe the suite's folders and, when capture is installed, its direct authoring support. */
export function apiReadme(withData: boolean) {
  return structure + (withData ? authoringGuide : '')
}

/** Supply the Portuguese support of a new API suite outside the managed toolkit. */
export function apiSupport(withData: boolean): Record<string, string> {
  return {
    [PORTUGUESE_API.support + '/base-url.ts']: labOrigin,
    [PORTUGUESE_API.responseField]: responseField,
    [PORTUGUESE_API.helpers + '/.gitkeep']: '',
    ...(withData && { ...authoringFiles(), ...proofFiles() }),
  }
}
