import type { Candidate } from '../../../contracts/security.js'
import { candidate, child, parseJson, records, severityOf, str, strings } from './common.js'

const ZAP_RISK = ['info', 'baixa', 'media', 'alta'] as const

/** Normalise ZAP baseline or API scan JSON: one candidate per alert type with its affected URLs. */
export function normaliseZap(text: string): Candidate[] {
  return records(parseJson(text), 'site').flatMap((site) =>
    records(site, 'alerts').map((alert) => {
      const instances = records(alert, 'instances')
      const first = instances[0] ?? {}
      const risk = ZAP_RISK[Number(str(alert, 'riskcode'))] ?? 'info'
      return candidate({
        ferramentas: ['zap'],
        regra: 'zap-' + (str(alert, 'pluginid') || str(alert, 'alertRef')),
        titulo: str(alert, 'name') || str(alert, 'alert'),
        severidade: risk,
        cwe: ['CWE-' + str(alert, 'cweid')],
        endpoint: str(first, 'uri'),
        descricao: str(alert, 'desc').replace(/<[^>]+>/g, ''),
        evidencia: [
          str(first, 'method'),
          str(first, 'uri'),
          str(first, 'param'),
          str(first, 'evidence'),
        ]
          .filter(Boolean)
          .join(' '),
        ocorrencias: instances.length || Number(str(alert, 'count')) || 1,
      })
    }),
  )
}

/** Normalise nuclei JSON lines. */
export function normaliseNuclei(text: string): Candidate[] {
  return text
    .split('\n')
    .map((line) => parseJson(line.trim()))
    .filter((item) => item !== undefined)
    .map((item) => {
      const info = child(item, 'info')
      const classification = child(info, 'classification')
      return candidate({
        ferramentas: ['nuclei'],
        regra: str(item, 'template-id'),
        titulo: str(info, 'name') || str(item, 'template-id'),
        severidade: severityOf(str(info, 'severity')),
        cwe: strings(classification, 'cwe-id'),
        endpoint: str(item, 'matched-at') || str(item, 'host'),
        descricao: str(info, 'description') || 'Modelo do nuclei correspondeu à resposta do alvo.',
        evidencia: [str(item, 'matcher-name'), strings(item, 'extracted-results').join(' ')]
          .filter(Boolean)
          .join(' '),
      })
    })
}

/** Normalise nmap XML into one informational candidate per open port. */
export function normaliseNmap(text: string): Candidate[] {
  const ports = [...text.matchAll(/<port protocol="(\w+)" portid="(\d+)">([\s\S]*?)<\/port>/g)]
  return ports.flatMap((match) => {
    const body = match[3] ?? ''
    if (!/state="open"/.test(body)) return []
    const service = /<service ([^>]*)\/?>/.exec(body)?.[1] ?? ''
    const attribute = (name: string) => new RegExp(name + '="([^"]*)"').exec(service)?.[1] ?? ''
    const label = [attribute('name'), attribute('product'), attribute('version')]
      .filter(Boolean)
      .join(' ')
    return [
      candidate({
        ferramentas: ['nmap'],
        regra: 'nmap-open-port',
        titulo: `Porta ${match[2]}/${match[1]} aberta: ${label || 'serviço não identificado'}`,
        severidade: 'info',
        owaspHint: 'A05',
        endpoint: `:${match[2]}`,
        descricao:
          'Serviço acessível no endereço autorizado. Confirme se a exposição é esperada e a versão é atual.',
        evidencia: label,
      }),
    ]
  })
}
