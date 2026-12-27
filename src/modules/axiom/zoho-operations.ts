import type { Request } from './operations.js'
import type { ZohoLink } from './zoho/link.js'
import { safeFailure } from './zoho/link-failure.js'

/** Body only. Never pass this form to a notice, URL, agent or persistence layer. */
async function connect(link: ZohoLink, form: URLSearchParams) {
  const field = (name: string) => form.get(name)?.trim() ?? ''
  await link.connect({
    clientId: field('clientId'),
    clientSecret: field('clientSecret'),
    code: field('code'),
  })
  return 'Zoho Sprints conectado. A consulta às equipes funcionou.'
}

async function action(link: ZohoLink, form: URLSearchParams, op: string) {
  if (op === 'zoho-connect') {
    const { state } = link.status()
    return state === 'off' || state === 'error' ? connect(link, form) : undefined
  }
  if (op === 'zoho-test') {
    await link.test()
    return 'Acesso renovado e consulta às equipes confirmada.'
  }
  if (op === 'zoho-disconnect') {
    await link.disconnect()
    return 'Conexão removida deste produto neste computador.'
  }
  return undefined
}

/** Both the address and the submitted product must match. Never reuse the original form. */
export async function operateZoho({ space, center, form }: Request, op: string) {
  const page = '?view=connections&notice='
  try {
    if (!space.product || !space.zoho || space.zohoPending || space.product.id !== form.get('id'))
      return
    const message = await action(space.zoho, form, op)
    return message && page + center.tell('pass', message)
  } catch (error) {
    return page + center.tell('warn', safeFailure(error).message)
  } finally {
    for (const key of ['clientId', 'clientSecret', 'code']) form.delete(key)
  }
}
