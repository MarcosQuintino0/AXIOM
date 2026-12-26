/*
 * What the agents receive from the sources: names, counts and fixed sentences. No line of code or
 * document leaves this module, and a name that could carry a sentence is left out.
 */
import type { Connection, ImpactDossier } from './model.js'

const most = { changes: 12, reaches: 16, risks: 8, gaps: 10 }

/** A file, route, table or symbol. Spaces only separate the method from the route. */
const isName = (label: string) => /^(?:[A-Z]{3,7} )?[\w./{}@$-]{1,160}$/.test(label)

const pathOf = (via: Connection[]) =>
  via.map(({ from, link, to }) => `${from} ${link} ${to}`).join('; ')

/** Bounded signals of a dossier. The agent stays free to ignore them or to look elsewhere. */
export function signalsOf(dossier: ImpactDossier) {
  const changes = dossier.changes.filter((change) => isName(change.source))
  const reaches = dossier.reaches.filter(
    ({ change, target, via }) =>
      isName(change) && isName(target) && via.every(({ from, to }) => isName(from) && isName(to)),
  )
  const risks = dossier.risks.filter((risk) => isName(risk.change))
  const kept = {
    alteracoes: changes.slice(0, most.changes),
    alcances: reaches.slice(0, most.reaches),
    riscos: risks.slice(0, most.risks),
  }
  const omitted = (['changes', 'reaches', 'risks'] as const).reduce(
    (sum, name) => sum + dossier[name].length,
    -(kept.alteracoes.length + kept.alcances.length + kept.riscos.length),
  )
  return {
    aviso: dossier.origin.notice,
    uso: 'Sinais para levantar hipóteses. Não são roteiro, resultado esperado nem prova.',
    versao: dossier.version,
    alteracoes: kept.alteracoes.map((change) => ({
      arquivo: change.source,
      camada: change.layer,
      situacao: change.status,
      linhasAdicionadas: change.added,
      linhasRemovidas: change.removed,
      simbolos: change.symbols.filter(isName),
    })),
    alcances: kept.alcances.map((entry) => ({
      de: entry.change,
      para: entry.target,
      tipo: entry.kind,
      alcance: entry.reach,
      caminho: pathOf(entry.via),
    })),
    riscos: kept.riscos.map(({ title, priority, change }) => ({
      hipotese: title,
      prioridade: priority,
      arquivo: change,
    })),
    regrasCitadas: dossier.rules.map(({ id, mentions }) => ({
      id,
      fontes: [...new Set(mentions.map((mention) => mention.source))].filter(isName),
    })),
    lacunas: [...new Set(dossier.gaps.map((gap) => gap.text))].slice(0, most.gaps),
    itensOmitidos: omitted,
  }
}
