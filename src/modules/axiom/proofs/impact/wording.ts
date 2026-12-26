/* Sentences in Portuguese for the connections, gaps and limits of the source analysis. */
import type { EdgeKind } from '../../../../context/impact-types.js'
import type { SourceGap } from './model.js'

export const links: Readonly<Record<EdgeKind, string>> = {
  'tested-by': 'é importado pelo teste',
  'imported-by': 'é importado por',
  'declares-symbol': 'declara',
  'declares-endpoint': 'atende',
  'endpoint-tested-by': 'é chamado pelo teste',
  'endpoint-consumed-by': 'é chamado por',
  'endpoint-documented-by': 'está descrito em',
  'declares-table': 'define a tabela',
  'writes-table': 'grava em',
  'table-written-by': 'é gravado por',
  'table-read-by': 'é lido por',
}

const reasons = new Map([
  ['profile-refused', 'O perfil de fontes está fora do contrato ou não pôde ser lido.'],
  ['remote-refused', 'O repositório tem um endereço remoto e não foi lido.'],
  ['version-not-authorized', 'Nenhuma fonte foi autorizada para esta versão.'],
  ['analysis-failed', 'A análise das fontes parou por um erro inesperado.'],
  ['git-unavailable', 'O histórico Git autorizado não pôde ser lido.'],
  ['git-evidence-missing', 'Não há diferença Git disponível.'],
  ['git-no-visible-changes', 'Os dois commits não têm diferença visível.'],
  ['git-paths-omitted', 'Alguns arquivos da diferença ficaram fora por segurança.'],
  ['git-change-limit', 'A diferença tem mais arquivos do que a leitura aceita.'],
  ['git-hunks-clipped', 'Parte da diferença deste arquivo não foi lida.'],
  ['git-hunk-line-limit', 'Um trecho alterado é longo e pode ter sido cortado.'],
  ['git-patch-unavailable', 'A diferença deste arquivo não pôde ser lida.'],
  ['binary-change', 'O arquivo é binário e não foi comparado.'],
  ['folder-not-at-head', 'A pasta não está no commit da versão. As ligações podem ser de outra.'],
  ['source-differs', 'O arquivo na pasta difere do commit da versão.'],
  ['source-unavailable', 'A fonte autorizada não pôde ser lida.'],
  ['explicit-sources-missing', 'O perfil não indica arquivos para procurar ligações.'],
  ['existing-tests-unseen', 'Nenhum teste existente foi encontrado nas fontes.'],
  ['dossier-clipped', 'Há mais ligações ou riscos do que o limite guardado.'],
])

/** Tell the person what could not be read. An unknown code stays visible. */
export function gapOf(code: string, source?: string): SourceGap {
  const text = reasons.get(code) ?? `A leitura atingiu um limite (${code}).`
  return { code, text, ...(source ? { source } : {}) }
}

export const notice =
  'Fonte sintética local separada. Não é a versão instalada no laboratório, e os commits dela não são os do catálogo.'

export const limits: readonly string[] = [
  'As ligações vêm da leitura do texto, sem executar código. Uma ligação ausente não prova que não há impacto.',
  'Os testes encontrados nas fontes não foram executados. A cobertura deles é desconhecida.',
  'Os riscos são hipóteses para escolher testes. Eles não mudam o resultado da investigação.',
]
