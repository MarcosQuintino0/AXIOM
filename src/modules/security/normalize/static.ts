import type { Candidate } from '../../../contracts/security.js'
import { candidate, child, parseJson, records, severityOf, str, strings } from './common.js'

/** Normalise `semgrep --json` output. */
export function normaliseSemgrep(text: string): Candidate[] {
  return records(parseJson(text), 'results').map((item) => {
    const extra = child(item, 'extra')
    const metadata = child(extra, 'metadata')
    const rule = str(item, 'check_id').split('.').slice(-2).join('.')
    return candidate({
      ferramentas: ['semgrep'],
      regra: rule,
      titulo: rule.replaceAll('-', ' '),
      severidade: severityOf(str(extra, 'severity')),
      cwe: strings(metadata, 'cwe'),
      owaspHint: strings(metadata, 'owasp').join(' '),
      arquivo: str(item, 'path').replace(/^\/src\//, ''),
      linha: Number(str(child(item, 'start'), 'line')) || undefined,
      descricao: str(extra, 'message'),
      evidencia: str(extra, 'lines') === 'requires login' ? '' : str(extra, 'lines'),
    })
  })
}

/** Normalise gitleaks JSON. Values are already redacted by the tool and are masked again. */
export function normaliseGitleaks(text: string): Candidate[] {
  const data = parseJson(text)
  const items = Array.isArray(data) ? records({ items: data }, 'items') : []
  return items.map((item) =>
    candidate({
      ferramentas: ['gitleaks'],
      regra: str(item, 'RuleID'),
      titulo: 'Segredo no código: ' + (str(item, 'Description') || str(item, 'RuleID')),
      severidade: 'alta',
      cwe: ['CWE-798'],
      arquivo: str(item, 'File').replace(/^\/src\//, ''),
      linha: Number(str(item, 'StartLine')) || undefined,
      descricao:
        'Credencial ou chave que parece real foi gravada no código ou em um arquivo de configuração.',
      evidencia: str(item, 'Match') || str(item, 'Secret'),
    }),
  )
}

function trivyVulnerabilities(target: string, items: ReturnType<typeof records>): Candidate[] {
  return items.map((vuln) =>
    candidate({
      ferramentas: ['trivy'],
      regra: str(vuln, 'VulnerabilityID'),
      titulo: `Dependência vulnerável: ${str(vuln, 'PkgName')} ${str(vuln, 'InstalledVersion')}`,
      severidade: severityOf(str(vuln, 'Severity')),
      cwe: strings(vuln, 'CweIDs'),
      owaspHint: 'A06',
      arquivo: target,
      descricao: `${str(vuln, 'VulnerabilityID')}: ${str(vuln, 'Title')}. Corrigida em: ${str(vuln, 'FixedVersion') || 'sem correção publicada'}.`,
      evidencia: `${str(vuln, 'PkgName')}@${str(vuln, 'InstalledVersion')}`,
    }),
  )
}

function trivyOthers(target: string, result: ReturnType<typeof child>): Candidate[] {
  const secrets = records(result, 'Secrets').map((secret) =>
    candidate({
      ferramentas: ['trivy'],
      regra: str(secret, 'RuleID'),
      titulo: 'Segredo no código: ' + str(secret, 'Title'),
      severidade: severityOf(str(secret, 'Severity')),
      cwe: ['CWE-798'],
      arquivo: target,
      linha: Number(str(secret, 'StartLine')) || undefined,
      descricao: 'Possível credencial gravada em arquivo.',
      evidencia: str(secret, 'Match'),
    }),
  )
  const misconfigs = records(result, 'Misconfigurations').map((item) =>
    candidate({
      ferramentas: ['trivy'],
      regra: str(item, 'ID'),
      titulo: str(item, 'Title'),
      severidade: severityOf(str(item, 'Severity')),
      owaspHint: 'A05',
      arquivo: target,
      linha:
        Number(str(child(child(item, 'CauseMetadata'), 'x'), 'x')) ||
        Number(str(child(item, 'CauseMetadata'), 'StartLine')) ||
        undefined,
      descricao: str(item, 'Message'),
      evidencia: str(item, 'Resolution'),
    }),
  )
  return [...secrets, ...misconfigs]
}

/** Normalise `trivy fs --format json`. */
export function normaliseTrivy(text: string): Candidate[] {
  return records(parseJson(text), 'Results').flatMap((result) => {
    const target = str(result, 'Target')
    return [
      ...trivyVulnerabilities(target, records(result, 'Vulnerabilities')),
      ...trivyOthers(target, result),
    ]
  })
}
