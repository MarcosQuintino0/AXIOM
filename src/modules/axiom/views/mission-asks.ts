/** Guidance, the open question and the extra review. None of these screens refreshes alone. */
import {
  decision,
  form,
  notice,
  panel,
  readout,
  selectField,
  textArea,
  textLink,
} from '../design/components.js'
import { placedHref } from '../list-place.js'
import type { AttemptView, QuestionView } from '../missions/model.js'
import { teamOf } from '../missions/team.js'
import { stepPage } from './mission-frame.js'
import { dollars } from './mission-mode.js'
import {
  act,
  agentDetail,
  canRaise,
  effortNames,
  isOpen,
  isReal,
  kindNames,
  type MissionProps,
  unavailable,
} from './mission-shared.js'
import { hidden } from './setup-parts.js'

const back = ({ params }: MissionProps, { id }: AttemptView, label: string) =>
  textLink({ href: placedHref(params, 'mission', { id }), label, icon: 'back' })

const closed = (props: MissionProps, attempt: AttemptView, title: string) =>
  stepPage(
    props,
    attempt,
    { title, subtitle: 'Esta investigação já terminou.' },
    `<div>${back(props, attempt, 'Voltar')}</div>`,
  )

const missing = () => unavailable('Investigação indisponível', 'missions', 'Investigações')

/** Orientar o agente: a message that is received in the next safe step. */
export function missionGuide(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  if (!attempt) return missing()
  if (!isOpen(attempt)) return closed(props, attempt, 'Orientar o agente')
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
  return stepPage(
    props,
    attempt,
    { title: 'Orientar o agente', subtitle: 'O trabalho continua enquanto você escreve.' },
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
        decision(back(props, attempt, 'Voltar sem alterar')),
    ),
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
    return answered(question) + decision(back(props, attempt, 'Voltar'))
  const answer = (value: string, label: string, kind: 'primary' | 'secondary') =>
    act(props, {
      op: 'mission-answer',
      id: attempt.id,
      label,
      kind,
      fields: { decision: value },
    })
  return decision(
    back(props, attempt, 'Voltar sem decidir'),
    answer('decide', 'Decidir só nesta investigação', 'secondary'),
    answer('keep', 'Manter inconclusivo', 'primary'),
  )
}

/** Dúvida: two sources disagree and only the scenario that depends on the answer waits. */
export function missionQuestion(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  const question = attempt?.question
  if (!attempt) return missing()
  if (!question) return closed(props, attempt, 'Sem dúvida aberta')
  const { spec } = question
  return stepPage(
    props,
    attempt,
    { title: 'Dúvida sobre a regra', subtitle: `Só o ${spec.caseId} aguarda uma definição.` },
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
    ),
  )
}

const authorize = (props: MissionProps, attempt: AttemptView, label: string, bodyHtml: string) =>
  form({ csrf: props.key, op: 'mission-raise', id: attempt.id, label, kind: 'primary', bodyHtml })

/** What a reviewer changes in a real investigation. Only Claude works in it. */
function realReview(props: MissionProps, attempt: AttemptView) {
  const limits = props.desk.realAgents?.limitUsd
  if (!limits)
    return {
      items: [],
      html: notice(
        'idle',
        'Para chamar o revisor, abra o painel com AXIOM_AGENTS=1 e AXIOM_REAL_MISSIONS=1.',
      ),
    }
  return {
    items: [
      { name: kindNames.reviewer, text: `Claude, ${agentDetail('claude', 'reviewer')}` },
      {
        name: 'Novo teto de custo',
        text: `Com o revisor, a investigação inteira pode custar até ${dollars(limits.moderate)}. O que já foi gasto entra na conta.`,
      },
    ],
    html:
      notice(
        'warn',
        'O revisor chama o Claude real. O texto fictício vai para o provedor e consome cota.',
      ) + authorize(props, attempt, 'Autorizar revisão com o Claude', hidden('reviewer', 'claude')),
  }
}

/** In the simulation the reviewer is a choice, and the simulated one is the default. */
function simulatedReview(props: MissionProps, attempt: AttemptView) {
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
  const warning = props.desk.allowAssistant
    ? notice(
        'warn',
        'Com Claude ou Codex, o texto fictício vai para o provedor e pode consumir cota. O custo é desconhecido e não há teto.',
      )
    : notice('idle', 'Inicie o painel com AXIOM_AGENTS=1 para usar Claude ou Codex.')
  return { items: [], html: warning + authorize(props, attempt, 'Autorizar revisão', field) }
}

function raisePanel(props: MissionProps, attempt: AttemptView) {
  const { effort, limitMinutes } = attempt.team
  const minutes = teamOf('moderate').limitMinutes
  const why = attempt.counts.failed
    ? 'Há falha registrada e ainda não há conferência independente.'
    : 'Um segundo agente confere o resultado sem ler a conclusão inicial.'
  const review = isReal(attempt) ? realReview(props, attempt) : simulatedReview(props, attempt)
  return panel(
    'Um segundo agente pode conferir',
    readout([
      { name: 'Motivo', text: why },
      {
        name: `${effortNames[effort]} para Moderado`,
        text: `O executor não muda. O revisor trabalha em sessão separada. O limite passa de ${limitMinutes} para ${minutes} minutos.`,
      },
      ...review.items,
      {
        name: 'O que será preservado',
        text: 'Fontes, plano e evidências desta tentativa. O revisor começa pelo caso restaurado.',
      },
    ]) +
      review.html +
      decision(back(props, attempt, `Manter ${effortNames[effort]}`)),
  )
}

/** Adicionar uma revisão: the person decides to spend more effort. */
export function missionRaise(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  if (!attempt) return missing()
  if (attempt.team.roles.some((role) => role.kind === 'reviewer'))
    return stepPage(
      props,
      attempt,
      { title: 'Adicionar uma revisão', subtitle: 'Esta investigação já tem revisor.' },
      `<div>${back(props, attempt, 'Voltar')}</div>`,
    )
  if (!canRaise(props.desk, attempt)) return closed(props, attempt, 'Adicionar uma revisão')
  const subtitle = isOpen(attempt)
    ? 'O executor continua trabalhando.'
    : 'A investigação reabre só para a revisão. O resultado e o texto são refeitos.'
  const title = 'Adicionar uma revisão?'
  return stepPage(props, attempt, { title, subtitle }, raisePanel(props, attempt))
}
