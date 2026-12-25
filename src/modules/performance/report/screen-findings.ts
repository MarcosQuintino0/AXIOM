import type {
  AchadoDeTela,
  ChamadoRelacionado,
  MudancaNoServidor,
  TelaInteira,
} from '../../../contracts/screen-finding.js'
import { ordensDePublicacao } from '../../../contracts/screen-finding.js'
import { findingCore, optionalTexts, refuseExcuses, refuseProofExcuses } from './findings.js'
import { Fields, type Problems } from './shape.js'

const safeId = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
/** A measured time, share or ratio written by hand: those only come from the evidence. */
const writtenNumber = /\d+(?:[.,]\d+)?\s*(?:ms|s|seg|segundos?|milissegundos?|%|vezes)(?!\p{L})/iu
const jargon = /(?<!\p{L})(?:LCP|CLS|TBT|FCP|INP|TTFB|p\s?(?:50|75|9\d))(?![\p{L}\d])/iu

/** Every text a person reads must be free of hand written numbers, jargon and excuses. */
function refuseTexts(fields: Fields, texts: readonly (string | undefined)[]): void {
  const found = texts.filter((text): text is string => text !== undefined)
  if (found.some((text) => writtenNumber.test(text)))
    fields.problems.add(
      fields.where,
      'não escreva tempos, porcentagens nem "vezes": o relatório escreve os números medidos',
    )
  if (found.some((text) => jargon.test(text)))
    fields.problems.add(fields.where, 'escreva sem siglas como LCP, CLS, TBT ou p95')
  refuseExcuses(fields, found)
}

function safe(fields: Fields, name: string): string {
  const value = fields.text(name)
  if (value && !safeId.test(value))
    fields.problems.add(fields.where, `"${name}" só aceita letras, números, . _ -`)
  return value
}

function solution(fields: Fields): AchadoDeTela['solucao'] {
  return {
    hoje: fields.text('hoje'),
    muda: fields.text('muda'),
    ...optionalTexts(fields, ['motivo']),
    ...(fields.has('passos') ? { passos: fields.strings('passos') } : {}),
  }
}

const related = (fields: Fields): ChamadoRelacionado => ({
  achado: safe(fields, 'achado'),
  ordem: fields.choice('ordem', ordensDePublicacao),
})

function loadTests(fields: Fields): string[] {
  const found = fields.strings('comparacao_api')
  if (found.some((id) => !safeId.test(id)))
    fields.problems.add(fields.where, '"comparacao_api" só aceita letras, números, . _ -')
  return found
}

const serverSide = (fields: Fields): MudancaNoServidor => ({
  versao: safe(fields, 'versao'),
  muda: fields.text('muda'),
  ordem: fields.choice('ordem', ordensDePublicacao),
})

type Extra = Pick<AchadoDeTela, 'imagens' | 'relacionados' | 'comparacao_api' | 'servidor'>

function extras(fields: Fields): Extra {
  const pictures = fields.has('imagens') ? fields.child('imagens') : null
  return {
    ...(pictures
      ? { imagens: { antes: pictures.text('antes'), depois: pictures.text('depois') } }
      : {}),
    ...(fields.has('relacionados')
      ? { relacionados: fields.children('relacionados').map(related) }
      : {}),
    ...(fields.has('comparacao_api') ? { comparacao_api: loadTests(fields) } : {}),
    ...(fields.has('servidor') ? { servidor: serverSide(fields.child('servidor')) } : {}),
  }
}

function screenFinding(fields: Fields): AchadoDeTela {
  const core = findingCore(fields)
  const found: AchadoDeTela = {
    ...core,
    acao: fields.text('acao'),
    tela: fields.text('tela'),
    comparacao: safe(fields, 'comparacao'),
    explicacao: fields.text('explicacao'),
    solucao: solution(fields.child('solucao')),
    ...extras(fields),
  }
  const { acao, tela, explicacao, causa, solucao, riscos, desfazer } = found
  refuseProofExcuses(fields, core, solucao.passos)
  refuseTexts(fields, [
    ...[acao, tela, explicacao, causa.texto, desfazer, found.servidor?.muda],
    ...[solucao.hoje, solucao.muda, solucao.motivo, ...(solucao.passos ?? [])],
    ...riscos.flatMap((risk) => [risk.alvo, risk.descricao, risk.conclusao, risk.pergunta]),
  ])
  return found
}

/** Screen findings of the findings file; empty when it has none. */
export function parseScreenFindings(value: unknown, problems: Problems): AchadoDeTela[] {
  const fields = new Fields(value, 'achados.json', problems)
  if (!fields.has('achados_de_tela')) return []
  return fields.children('achados_de_tela').map(screenFinding)
}

function wholeScreen(fields: Fields): TelaInteira {
  return {
    comparacao: safe(fields, 'comparacao'),
    tela: safe(fields, 'tela'),
    ...(fields.has('api') ? { api: safe(fields, 'api') } : {}),
  }
}

/** Whole screen measurements the findings file shows; empty when it has none. */
export function parseWholeScreens(value: unknown, problems: Problems): TelaInteira[] {
  const fields = new Fields(value, 'achados.json', problems)
  if (!fields.has('telas_inteiras')) return []
  return fields.children('telas_inteiras').map(wholeScreen)
}
