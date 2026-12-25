import type { AchadosFile, Evidencia } from '../../../contracts/performance.js'
import { insideFile, lines, readText, searchSources } from './files.js'
import type { Problems } from './shape.js'

export interface EvidenceRoots {
  sources: readonly string[]
  /** Mission evidence folder. */
  folder: string
}

async function codeMatches(
  roots: EvidenceRoots,
  file: string,
  linha: number,
  trecho: string,
): Promise<'ok' | 'missing' | 'different'> {
  const expected = lines(trecho.trim()).map((line) => line.trim())
  let found = false
  for (const source of roots.sources) {
    const target = await insideFile(source, file)
    const content = target === null ? null : await readText(target)
    if (content === null) continue
    found = true
    const actual = lines(content).slice(linha - 1, linha - 1 + expected.length)
    const same = expected.every((line, index) => actual[index]?.includes(line))
    if (same) return 'ok'
  }
  return found ? 'different' : 'missing'
}

async function checkSearch(
  roots: EvidenceRoots,
  evidence: Extract<Evidencia, { tipo: 'busca' }>,
  where: string,
  problems: Problems,
): Promise<void> {
  const real = await searchSources(roots.sources, evidence.texto)
  const declared = new Set(evidence.ocorrencias.map((hit) => hit.replaceAll('\\', '/')))
  const missing = real.filter((hit) => !declared.has(hit))
  const extra = [...declared].filter((hit) => !real.includes(hit))
  if (missing.length)
    problems.add(where, `a busca também encontrou ${missing.slice(0, 10).join(', ')}`)
  if (extra.length) problems.add(where, `a busca não encontrou ${extra.slice(0, 10).join(', ')}`)
}

async function checkOne(
  roots: EvidenceRoots,
  evidence: Evidencia,
  where: string,
  problems: Problems,
): Promise<void> {
  if (evidence.tipo === 'busca') return checkSearch(roots, evidence, where, problems)
  if (evidence.tipo === 'arquivo') {
    if ((await insideFile(roots.folder, evidence.arquivo)) === null)
      problems.add(where, `"${evidence.arquivo}" não existe dentro da pasta de evidências`)
    return
  }
  const result = await codeMatches(roots, evidence.arquivo, evidence.linha, evidence.trecho)
  if (result === 'missing') problems.add(where, `"${evidence.arquivo}" não existe nas fontes`)
  if (result === 'different')
    problems.add(where, `o trecho não está na linha ${evidence.linha} de ${evidence.arquivo}`)
}

/** A reference used by `sem_recomendacao`: an evidence ID, an evidence file or `source:line`. */
async function resolves(
  roots: EvidenceRoots,
  ids: ReadonlySet<string>,
  reference: string,
): Promise<boolean> {
  if (ids.has(reference) || (await insideFile(roots.folder, reference)) !== null) return true
  const match = /^(.*?):(\d+)(?:-\d+)?$/.exec(reference)
  const file = match?.[1] ?? reference
  for (const source of roots.sources) {
    const target = await insideFile(source, file)
    if (target === null) continue
    const content = await readText(target)
    return content !== null && Number(match?.[2] ?? 1) <= lines(content).length
  }
  return false
}

/** Check that every cited evidence exists and says what the finding claims. */
export async function checkEvidence(
  roots: EvidenceRoots,
  findings: {
    achados: readonly { id: string; evidencias: readonly Evidencia[] }[]
    sem_recomendacao: AchadosFile['sem_recomendacao']
  },
  problems: Problems,
): Promise<void> {
  const ids = new Set<string>()
  for (const achado of findings.achados) {
    for (const evidence of achado.evidencias) {
      ids.add(evidence.id)
      await checkOne(roots, evidence, `${achado.id}/${evidence.id}`, problems)
    }
  }
  for (const item of findings.sem_recomendacao) {
    const where = `sem_recomendacao ${item.api}`
    if (!item.evidencias.length) problems.add(where, 'precisa de evidência')
    for (const reference of item.evidencias)
      if (!(await resolves(roots, ids, reference)))
        problems.add(where, `evidência "${reference}" não existe`)
  }
}
