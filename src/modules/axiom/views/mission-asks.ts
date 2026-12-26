/** Guidance, the open question and the extra review. None of these screens refreshes alone. */
import {
  contextHeader,
  decision,
  esc,
  form,
  href,
  notice,
  panel,
  readout,
  selectField,
  textArea,
  textLink,
} from '../design/components.js'
import type { AttemptView, QuestionView } from '../missions/model.js'
import { teamOf } from '../missions/team.js'
import {
  act,
  agentDetail,
  canRaise,
  effortNames,
  isOpen,
  kindNames,
  type MissionProps,
  ticketLink,
  unavailable,
} from './mission-shared.js'

const back = (attempt: AttemptView, label: string) =>
  textLink({ href: href('mission', { id: attempt.id }), label, icon: 'back' })

const head = (attempt: AttemptView, title: string, text: string) =>
  contextHeader({ title, partsHtml: [ticketLink(attempt), esc(text)] })

const closed = (attempt: AttemptView, title: string) =>
  head(attempt, title, 'Esta investigação já terminou.') + `<div>${back(attempt, 'Voltar')}</div>`

const missing = () => unavailable('Investigação indisponível', 'missions', 'Investigações')

/** Orientar o agente: a message that is received in the next safe step. */
export function missionGuide(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  if (!attempt) return missing()
  if (!isOpen(attempt)) return closed(attempt, 'Orientar o agente')
  const send = form({
    csrf: props.key,
    op: 'mission-guide',
    id: attempt.id,
    label: 'Enviar orientação',
    kind: 'primary',
    bodyHtml: textArea({
      name: 'text',
      label: 'Orientação',
      value: '',
      rows: 4,
      maxLength: 2000,
      help: 'Exemplo: confira também a venda com parcelas já liquidadas.',
    }),
  })
  return (
    head(attempt, 'Orientar o agente', 'O trabalho continua enquanto você escreve.') +
    panel(
      'Incluir uma verificação',
      readout([
        {
          name: 'Quando entra em vigor',
          text: 'O agente recebe a mensagem na próxima etapa segura. A verificação atual continua.',
        },
        {
          name: 'Limites',
          text: 'A orientação não autoriza outro provedor, acesso ao produto original ou mais esforço.',
        },
      ]) +
        send +
        decision(back(attempt, 'Voltar sem alterar')),
    )
  )
}

function answered(question: QuestionView) {
  const words = {
    open: 'Dúvida em aberto.',
    kept: 'O cenário foi mantido inconclusivo.',
    decided: 'Decidido só para esta investigação. Nenhuma regra mudou.',
    expired: 'A investigação terminou antes da resposta. O cenário fica sem conclusão.',
  }
  return notice('idle', words[question.state], { icon: 'ask' })
}

function choices(props: MissionProps, attempt: AttemptView, question: QuestionView) {
  if (question.state !== 'open' || !isOpen(attempt))
    return answered(question) + decision(back(attempt, 'Voltar'))
  const answer = (value: string, label: string, kind: 'primary' | 'secondary') =>
    act(props, {
      op: 'mission-answer',
      id: attempt.id,
      label,
      kind,
      fields: { decision: value },
    })
  return decision(
    back(attempt, 'Voltar sem decidir'),
    answer('decide', 'Decidir só nesta investigação', 'secondary'),
    answer('keep', 'Manter inconclusivo', 'primary'),
  )
}

/** Dúvida: two sources disagree and only the scenario that depends on the answer waits. */
export function missionQuestion(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  const question = attempt?.question
  if (!attempt) return missing()
  if (!question) return closed(attempt, 'Sem dúvida aberta')
  const { spec } = question
  return (
    head(attempt, 'Dúvida sobre a regra', `Só o ${spec.caseId} aguarda uma definição.`) +
    panel(
      spec.title,
      readout([
        ...spec.sources.map((source) => ({ name: source.name, text: source.text })),
        { name: 'Se você decidir', text: spec.decision },
        {
          name: 'Se mantiver inconclusivo',
          text: 'O cenário fica sem conclusão e o Knowledge Core não muda.',
        },
      ]) + choices(props, attempt, question),
    )
  )
}

function raiseForm(props: MissionProps, attempt: AttemptView) {
  const disabled = !props.desk.allowAssistant
  const real = (value: 'claude' | 'codex', label: string) => ({
    value,
    label: `${label}, ${agentDetail(value, 'reviewer')}`,
    disabled,
  })
  const field = selectField({
    name: 'reviewer',
    label: kindNames.reviewer,
    selected: 'simulated',
    options: [
      { value: 'simulated', label: 'Simulado, sem IA' },
      real('claude', 'Claude'),
      real('codex', 'Codex'),
    ],
  })
  return form({
    csrf: props.key,
    op: 'mission-raise',
    id: attempt.id,
    label: 'Autorizar revisão',
    kind: 'primary',
    bodyHtml: field,
  })
}

function raisePanel(props: MissionProps, attempt: AttemptView) {
  const { effort, limitMinutes } = attempt.team
  const minutes = teamOf('moderate').limitMinutes
  const why = attempt.counts.failed
    ? 'Há falha registrada e ainda não há conferência independente.'
    : 'Um segundo agente confere o resultado sem ler a conclusão inicial.'
  const warning = props.desk.allowAssistant
    ? notice(
        'warn',
        'Com Claude ou Codex, o texto fictício vai para o provedor, pode consumir cota e o custo é desconhecido.',
      )
    : notice('idle', 'Inicie o painel com AXIOM_AGENTS=1 para usar Claude ou Codex.')
  return panel(
    'Um segundo agente pode conferir',
    readout([
      { name: 'Motivo', text: why },
      {
        name: `${effortNames[effort]} para Moderado`,
        text: `O executor não muda. O revisor trabalha em sessão separada. O limite passa de ${limitMinutes} para ${minutes} minutos.`,
      },
      {
        name: 'O que será preservado',
        text: 'Fontes, plano e evidências desta tentativa. O revisor começa pelo caso restaurado.',
      },
    ]) +
      warning +
      raiseForm(props, attempt) +
      decision(back(attempt, `Manter ${effortNames[effort]}`)),
  )
}

/** Adicionar uma revisão: the person decides to spend more effort. */
export function missionRaise(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  if (!attempt) return missing()
  if (attempt.team.roles.some((role) => role.kind === 'reviewer'))
    return (
      head(attempt, 'Adicionar uma revisão', 'Esta investigação já tem revisor.') +
      `<div>${back(attempt, 'Voltar')}</div>`
    )
  if (!canRaise(props.desk, attempt)) return closed(attempt, 'Adicionar uma revisão')
  const text = isOpen(attempt)
    ? 'O executor continua trabalhando.'
    : 'A investigação reabre só para a revisão. O parecer e o texto são refeitos.'
  return head(attempt, 'Adicionar uma revisão?', text) + raisePanel(props, attempt)
}
