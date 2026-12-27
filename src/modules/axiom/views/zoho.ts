import { blockTitle, esc, mark, surface, v2Form } from '../design/components.js'
import { disclosure } from '../design/v2-detail.js'
import { when } from '../format.js'
import type { ConnectionStatus } from '../zoho/link.js'
import type { Props } from './props.js'

const names = {
  off: 'Desligado',
  connected: 'Conectado',
  unverified: 'Verificação pendente',
  error: 'Verifique a conexão',
}

/** Short name for the link in the product summary and the integration panel. */
export const linkLabel = (state: ConnectionStatus['state'] = 'off') => names[state]

function stateMark({ state }: ConnectionStatus) {
  const label = linkLabel(state)
  if (state === 'connected') return mark('pass', 'check', label)
  return mark(state === 'off' ? 'idle' : 'warn', 'link', label)
}

function secret(name: string, label: string) {
  return `<label class="field"><span>${esc(label)}</span><input class="input" type="password" required autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="4096" name="${esc(name)}"></label>`
}

/** Reading only: teams, projects, their columns and types, boards and items. */
const scopes = ['teams', 'projects', 'projectsettings', 'sprints', 'items']
  .map((area) => `ZohoSprints.${area}.READ`)
  .join(',')

function authorize(csrf: string, id: string) {
  const bodyHtml = [
    '<p>Na aba <strong>Client Secret</strong> do Self Client, copie os dois dados do aplicativo.</p>',
    secret('clientId', 'Client ID'),
    secret('clientSecret', 'Client Secret'),
    `<p>Em <strong>Generate Code</strong>, use <code>${scopes}</code> e gere um código de uso único. Cole aqui antes de vencer. Todas as permissões são só de leitura.</p>`,
    secret('code', 'Código gerado no Zoho'),
    '<p class="v2-fine">O Windows protege os dados de renovação na sua conta. O código é usado uma vez. Válido para contas zoho.com.</p>',
  ].join('')
  return v2Form({
    csrf,
    id,
    op: 'zoho-connect',
    label: 'Conectar ao Zoho',
    icon: 'link',
    kind: 'primary',
    bodyHtml: `<div class="stack">${bodyHtml}</div>`,
  })
}

function controls(csrf: string, id: string, status: ConnectionStatus) {
  if (status.state === 'off') return authorize(csrf, id)
  const test = v2Form({
    csrf,
    id,
    op: 'zoho-test',
    label: 'Testar conexão',
    icon: 'check',
    kind: 'outline',
  })
  const remove = v2Form({ csrf, id, op: 'zoho-disconnect', label: 'Desconectar', kind: 'outline' })
  const warning =
    '<p>Os dados de acesso, o quadro escolhido e os chamados lidos deste produto serão apagados neste computador. Para reconectar, gere um novo código. A autorização no Zoho continuará ativa.</p>'
  const redo =
    status.state === 'error'
      ? disclosure(
          { id: 'zoho-redo', label: 'Conectar novamente', kind: 'more' },
          authorize(csrf, id),
        )
      : ''
  return (
    `<div class="v2-row">${test}</div>` +
    redo +
    disclosure(
      { id: 'zoho-remove', label: 'Desconectar deste produto', kind: 'more' },
      warning + remove,
    )
  )
}

/** Reading teams checks the credential, not access to a project's tickets. */
export function zohoPanel({ space, key }: Props) {
  if (!space.product) return ''
  if (!space.zoho)
    return surface(
      blockTitle('link', 'Zoho Sprints', stateMark({ state: 'off' })) +
        '<p>A conexão protegida pelo painel está disponível no Windows.</p>',
    )
  if (space.zohoPending)
    return surface(
      blockTitle('link', 'Zoho Sprints', stateMark({ state: 'unverified' })) +
        '<p>Use <strong>Sincronizar</strong> para verificar a conexão deste produto.</p>',
    )
  const { name, id } = space.product
  const status = space.zoho.status()
  const last = status.checkedAt
    ? `<small>Última verificação · ${esc(when(status.checkedAt))}</small>`
    : ''
  const note = status.message ? `<p>${esc(status.message)}</p>` : ''
  const renewal =
    status.state === 'connected'
      ? '<p><strong>Renovação automática ativa.</strong> O acesso é renovado quando necessário, ao consultar o Zoho.</p>'
      : ''
  const intro = `<p><strong>${esc(name)}</strong> · Somente leitura. A AXIOM lê só o quadro que você escolher para a Fila de QA. Nada é alterado no Zoho.</p>`
  return surface(
    blockTitle('link', 'Zoho Sprints', stateMark(status)) +
      `<div class="stack">${intro}${renewal}${last}${note}${controls(key, id, status)}</div>`,
    'v2-zoho',
  )
}
