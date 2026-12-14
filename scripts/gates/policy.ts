type Level = 'blocker' | 'warning' | 'insight'
type Phase = 'static' | 'test' | 'release'
export interface Gate {
  command: string
  title: string
  action: string
  phase: Phase
  level: Level
}

export interface Result extends Gate {
  status: 'passed' | 'failed' | 'unavailable'
  durationMs: number
  exitCode: number | null
  warnings: string[]
}

const rules: Gate[] = [
  {
    command: 'typecheck',
    title: 'Tipos',
    action: 'Confira a assinatura e valide os dados de entrada.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'lint',
    title: 'Qualidade do código',
    action: 'Corrija os diagnósticos sem criar exceções no registro de limites.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'lint:architecture',
    title: 'Arquitetura',
    action: 'Consulte o mapa e verifique a direção das dependências.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'lint:duplicates',
    title: 'Duplicação',
    action: 'Isole a regra comum e preserve os casos específicos.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'format:check',
    title: 'Formatação',
    action: 'Execute npm run format e confira o diff.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'lint:docs',
    title: 'Documentação',
    action: 'Corrija os links e a estrutura Markdown indicados.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'validar:skills',
    title: 'Contratos das skills',
    action: 'Revise os exemplos, schemas e fontes das medições.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'tools:check',
    title: 'Catálogo de ferramentas',
    action: 'Confira os vínculos entre as ferramentas, contratos e skills.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'docs:check',
    title: 'Referência executável',
    action: 'Corrija os links e exemplos. Gere a referência com docs:generate.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'lint:integrity',
    title: 'Integridade dos testes e componentes',
    action: 'Conclua modelos incompletos e restaure testes desativados.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'lint:unused',
    title: 'Arquivos e dependências',
    action: 'Verifique entradas públicas, referências dinâmicas e remova código sem uso.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'inspect:maintainability',
    title: 'Manutenção',
    action: 'Corrija os avisos de manutenção e repita a verificação.',
    phase: 'static',
    level: 'blocker',
  },
  {
    command: 'inspect:architecture',
    title: 'Mapa do código',
    action: 'Consulte as relações entre módulos e as áreas de mudança frequente.',
    phase: 'static',
    level: 'insight',
  },
  {
    command: 'test',
    title: 'Suíte de testes',
    action: 'Investigue o primeiro erro e confirme a intenção do teste.',
    phase: 'test',
    level: 'blocker',
  },
  {
    command: 'example',
    title: 'Ciclo de compatibilidade',
    action: 'Confira a regressão gerada e os artefatos da missão sintética.',
    phase: 'release',
    level: 'blocker',
  },
]

/** Use a named profile so a partial run cannot be mistaken for a complete one. */
export function plan(profile: string): Gate[] {
  if (profile === 'static') return rules.filter((rule) => rule.phase === 'static')
  if (profile === 'test') return rules.filter((rule) => rule.phase === 'test')
  if (profile === 'check') return rules.filter((rule) => rule.phase !== 'release')
  if (profile === 'release') return rules.slice()
  throw new Error('Unknown gate profile: ' + profile)
}

/** Integrity notes can accompany a reviewed change. Maintenance must have no diagnostics. */
export function passedGate(result: Result): boolean {
  return (
    result.status === 'passed' &&
    result.exitCode === 0 &&
    (result.command !== 'inspect:maintainability' || result.warnings.length === 0)
  )
}

/** Evaluate the expected command list, never the severity asserted by an external result. */
export function approved(expected: Gate[], results: Result[]): boolean {
  if (!expected.some((rule) => rule.level === 'blocker') || results.length !== expected.length)
    return false
  return expected.every((rule) => {
    const rows = results.filter((entry) => entry.command === rule.command)
    const result = rows[0]
    if (!result || rows.length !== 1 || result.status === 'unavailable') return false
    return (
      passedGate(result) ||
      (result.status === 'failed' &&
        rule.level === 'warning' &&
        result.exitCode === 1 &&
        result.warnings.length > 0)
    )
  })
}
