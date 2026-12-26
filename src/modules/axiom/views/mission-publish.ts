/** Relato and Release Note: preview, approval, uncertain sending and receipt. */
import {
  decision,
  form,
  href,
  linkButton,
  notice,
  panel,
  readout,
  textArea,
  textLink,
} from '../design/components.js'
import type { AttemptSummary, Publication, PublicationKind } from '../missions/model.js'
import { reusableRetest } from '../missions/retest.js'
import { usesRealClient } from '../missions/team.js'
import { stepPage } from './mission-frame.js'
import { dollars, modeName } from './mission-mode.js'
import {
  act,
  agentDetail,
  agentName,
  baseName,
  effortNames,
  isReal,
  type MissionProps,
  nextNumber,
  unavailable,
} from './mission-shared.js'

const words = {
  report: {
    missing: 'Relato indisponível',
    draft: 'Aprovar o relato?',
    confirmed: 'Relato enviado na simulação',
    text: 'Comentário',
    approve: 'Aprovar e enviar na simulação',
    scope: 'Somente este texto e estes anexos no chamado indicado. A aprovação não publica uma RN.',
  },
  note: {
    missing: 'RN indisponível',
    draft: 'Prévia da Release Note',
    confirmed: 'Release Note aprovada na simulação',
    text: 'Notas da versão',
    approve: 'Aprovar a RN na simulação',
    scope: 'Aprovação separada do relato. Mudar texto, versão ou destino exige nova aprovação.',
  },
} as const

function title(publication: Publication) {
  const { state, kind } = publication
  if (state === 'draft') return words[kind].draft
  if (state === 'confirmed') return words[kind].confirmed
  return state === 'uncertain' ? 'Envio a conferir' : 'Envio em andamento'
}

const back = (attempt: AttemptSummary) => {
  const retest = attempt.kind === 'retest'
  return textLink({
    href: href(retest ? 'mission-retest' : 'mission', { id: attempt.id }),
    label: retest ? 'Voltar ao reteste' : 'Voltar à investigação',
    icon: 'back',
  })
}

function approval(props: MissionProps, publication: Publication) {
  const approve = (label: string, lose: boolean) =>
    act(props, {
      op: 'mission-approve',
      id: publication.id,
      label,
      kind: lose ? 'quiet' : 'primary',
      fields: { digest: publication.digest, ...(lose ? { lose: '1' } : {}) },
    })
  return [
    approve('Aprovar e simular perda da resposta', true),
    approve(words[publication.kind].approve, false),
  ]
}

function editor(props: MissionProps, publication: Publication) {
  const edit = form({
    csrf: props.key,
    op: 'mission-edit',
    id: publication.id,
    label: 'Gerar nova prévia',
    bodyHtml: textArea({
      name: 'text',
      label: 'Texto',
      value: publication.text,
      rows: 8,
      maxLength: 4000,
      help: 'Mudar o texto cria outra prévia, que precisa de nova aprovação.',
    }),
  })
  return panel('Alterar o texto', edit)
}

function draft(props: MissionProps, attempt: AttemptSummary, publication: Publication) {
  const preview = readout([
    { name: 'Versão', text: publication.version },
    { name: words[publication.kind].text, text: publication.text },
    { name: 'Anexos', text: publication.attachments.join('\n') || 'Nenhum anexo' },
    { name: 'Alcance da aprovação', text: words[publication.kind].scope },
  ])
  return (
    panel(publication.target, preview + decision(back(attempt), ...approval(props, publication))) +
    editor(props, publication)
  )
}

function uncertain(props: MissionProps, attempt: AttemptSummary, publication: Publication) {
  const check = act(props, {
    op: 'mission-check',
    id: publication.id,
    label: 'Conferir no destino',
    kind: 'primary',
  })
  return panel(
    'Não reenviar sem confirmação',
    readout([
      {
        name: 'O que aconteceu',
        text: 'O texto foi transmitido, mas a resposta não chegou. Ainda não há recibo.',
      },
      {
        name: 'Como recuperar',
        text: 'Consultar o destino e comparar a operação com o conteúdo aprovado. Sem prova, o envio continua pendente.',
      },
    ]) + decision(back(attempt), check),
  )
}

function install(props: MissionProps, attempt: AttemptSummary) {
  const version = props.desk.catalog.fixedVersion
  const button = act(props, {
    op: 'mission-install',
    id: attempt.id,
    label: `Disponibilizar versão ${version} no laboratório`,
    kind: 'primary',
  })
  return (
    notice(
      'warn',
      `Outras investigações ativas no ${baseName(attempt.base)} terminam sem conclusão.`,
      { lead: 'Antes de instalar.' },
    ) + decision(back(attempt), button)
  )
}

/** The team that the retest repeats, with the model of each real client. */
function retestTeam({ team }: AttemptSummary) {
  const roles = team.roles.map(
    (role) =>
      `${agentName(role, role.kind === 'executor')} (${agentDetail(role.client, role.kind)})`,
  )
  return { name: 'Equipe do reteste', text: `${effortNames[team.effort]} · ${roles.join(', ')}` }
}

/** What the retest sends and may cost. The simulated publication never reaches a provider. */
function retestCost({ desk }: MissionProps, attempt: AttemptSummary) {
  const team = retestTeam(attempt)
  if (!usesRealClient(attempt.team))
    return readout([team, { name: 'Custo', text: 'Simulação sem IA. Nada vai para um provedor.' }])
  const limit = desk.realAgents?.limitUsd[attempt.team.effort]
  const cost =
    isReal(attempt) && limit !== undefined
      ? {
          name: 'Teto de custo do reteste',
          text: `Até ${dollars(limit)}. É um teto novo, separado do que a investigação original gastou.`,
        }
      : {
          name: 'Custo',
          text: 'Desconhecido e sem teto. Os agentes reais só dão sugestões, e o roteiro não muda.',
        }
  const sent = isReal(attempt)
    ? 'O chamado fictício, as regras, os cenários e as observações do laboratório vão para o provedor e consomem cota.'
    : 'O chamado fictício, as regras e os títulos dos cenários vão para o provedor e podem consumir cota.'
  return (
    readout([team, cost]) +
    notice('warn', `${sent} A publicação continua só na simulação.`, {
      lead: `O reteste usa IA real: ${modeName(attempt)}.`,
    })
  )
}

/** Why the same team cannot run now, or an empty string. The engine refuses it as well. */
function retestBlocked({ desk }: MissionProps, attempt: AttemptSummary) {
  if (!usesRealClient(attempt.team)) return ''
  if (isReal(attempt))
    return desk.allowAssistant && desk.realAgents
      ? ''
      : 'Para retestar, abra o painel com AXIOM_AGENTS=1 e AXIOM_REAL_MISSIONS=1.'
  return desk.allowAssistant ? '' : 'Para retestar, abra o painel com AXIOM_AGENTS=1.'
}

function retest(props: MissionProps, attempt: AttemptSummary) {
  const installation = props.desk.installation(attempt.base)
  const done = props.desk
    .ticket(attempt.ticket)
    ?.attempts.find((item) => reusableRetest(item, attempt.id, installation))
  if (done) {
    const link = { href: href('mission-retest', { id: done.id }), label: 'Ver reteste' }
    return decision(back(attempt), linkButton({ ...link, kind: 'primary' }))
  }
  const blocked = retestBlocked(props, attempt)
  if (blocked) {
    const lead = 'O reteste repete a equipe original, que usa IA real.'
    return (
      readout([retestTeam(attempt)]) + notice('idle', blocked, { lead }) + decision(back(attempt))
    )
  }
  const start = act(props, {
    op: 'mission-retest',
    id: attempt.id,
    label: 'Retestar correção',
    kind: 'primary',
    fields: { expected: nextNumber(props.desk, attempt.ticket) },
  })
  return retestCost(props, attempt) + decision(back(attempt), start)
}

/** After a confirmed report of a failure: install the fix, then retest it. */
function followUp(props: MissionProps, attempt: AttemptSummary) {
  if (attempt.outcome !== 'failed' || attempt.kind === 'retest') return decision(back(attempt))
  const installed = props.desk.installation(attempt.base).version
  if (attempt.version === props.desk.catalog.fixedVersion) return decision(back(attempt))
  if (installed === props.desk.catalog.fixedVersion) return retest(props, attempt)
  return install(props, attempt)
}

function history(props: MissionProps, attempt: AttemptSummary) {
  const links = [
    textLink({ href: href('ticket', { id: attempt.ticket }), label: 'Chamado', icon: 'arrow' }),
    attempt.origin
      ? textLink({
          href: href('mission', { id: attempt.origin }),
          label: 'Investigação original',
          icon: 'arrow',
        })
      : '',
    textLink({
      href: href(attempt.kind === 'retest' ? 'mission-retest' : 'mission', {
        id: attempt.id,
      }),
      label: attempt.kind === 'retest' ? 'Reteste' : 'Investigação',
      icon: 'arrow',
    }),
  ]
  return props.desk.attempt(attempt.id)
    ? panel('Histórico', `<div class="row">${links.join('')}</div>`)
    : ''
}

function confirmed(props: MissionProps, attempt: AttemptSummary, publication: Publication) {
  const isNote = publication.kind === 'note'
  const proof = readout([
    {
      name: 'Comprovante',
      text: `${publication.receipt}, ${publication.target}, versão ${publication.version}.`,
    },
    { name: 'Texto aprovado', text: publication.text },
  ])
  const next = isNote ? decision(back(attempt)) : followUp(props, attempt)
  return (
    panel('Envio confirmado pelo destino fictício', proof + next) +
    (isNote ? history(props, attempt) : '')
  )
}

function body(props: MissionProps, attempt: AttemptSummary, publication: Publication) {
  if (publication.state === 'draft') return draft(props, attempt, publication)
  if (publication.state === 'uncertain') return uncertain(props, attempt, publication)
  if (publication.state === 'confirmed') return confirmed(props, attempt, publication)
  const reload = linkButton({
    href: href(publication.kind === 'note' ? 'mission-note' : 'mission-report', { id: attempt.id }),
    label: 'Atualizar situação',
  })
  return panel('Aguardando o destino', `<div class="row">${reload}</div>` + decision(back(attempt)))
}

function publicationScreen(props: MissionProps, kind: PublicationKind) {
  const attempt = props.desk.attempt(props.id)
  const publication = attempt && props.desk.publication(attempt.id, kind)
  if (!attempt || !publication) return unavailable(words[kind].missing, 'missions', 'Investigações')
  const subtitle = `Versão ${publication.version} · Publicação só na simulação`
  const content = body(props, attempt, publication)
  return stepPage(attempt, { title: title(publication), subtitle }, content)
}

/** Relato to the fictional Zoho. */
export const missionReport = (props: MissionProps) => publicationScreen(props, 'report')

/** Release Note of the local version portal, approved on its own. */
export const missionNote = (props: MissionProps) => publicationScreen(props, 'note')
