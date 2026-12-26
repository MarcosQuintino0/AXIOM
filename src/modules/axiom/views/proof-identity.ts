/** Which execution a proof is: its name, the sales that it really used and whose the video is. */
import { notice } from '../design/components.js'
import type { CaseView } from '../missions/model.js'
import type { Proof } from '../proofs/model.js'
import { saleText } from './case-readings.js'
import { roundName, visuals } from './proof-shared.js'

/** Such as `venda nº 104`. Empty when the records of the execution do not have a sale. */
function salesOf({ steps }: Proof) {
  const written = steps.filter((step) => step.origin !== 'read').flatMap((step) => step.after)
  const ids = [...new Set(written.map((sale) => sale.id))]
  return saleText(ids.length ? `${ids.length === 1 ? 'venda' : 'vendas'} ${ids.join(', ')}` : '')
}

/** Such as `Reprodução · venda nº 105`. */
export const executionName = (proof: Proof, status: CaseView['status'] | undefined) =>
  [roundName(proof, status), salesOf(proof)].filter(Boolean).join(' · ')

/** Tells whose the recording is. Empty when there is nothing to watch. */
function ownMedia(proof: Proof, owner: string) {
  const items = visuals(proof)
  if (!items.length) return ''
  const video = items.some((item) => item.kind === 'video')
  const images = items.some((item) => item.kind === 'screenshot')
  if (video && images) return `O vídeo e as imagens abaixo são só ${owner}.`
  return video ? `O vídeo abaixo é só ${owner}.` : `As imagens abaixo são só ${owner}.`
}

/** What separates this execution from the others of its case. Empty when it is the only one. */
export function identityNotice(proof: Proof, own: Proof[], status: CaseView['status']) {
  const sales = salesOf(proof)
  if (proof.reproduces) {
    const first = own.find((item) => item.id === proof.reproduces)
    const before = first && salesOf(first)
    const failed = status === 'failed'
    const data = [before && `Execução original: ${before}.`, sales && `Repetição: ${sales}.`]
    const text = [
      failed
        ? 'O motor repetiu o teste com outros dados e a falha apareceu de novo.'
        : 'O motor repetiu o teste com outros dados e o valor foi diferente do esperado de novo. Isso não confirma uma falha.',
      ...data,
      ownMedia(proof, 'da repetição'),
    ]
    return notice('run', text.filter(Boolean).join(' '), {
      lead: failed ? 'Reprodução da falha.' : 'Repetição do teste.',
      icon: 'sync',
    })
  }
  if (own.length < 2 || proof.state === 'interrupted') return ''
  const text = [
    sales && `Dados usados: ${sales}.`,
    ownMedia(proof, 'desta execução'),
    'As outras execuções do caso abrem nos botões acima.',
  ]
  return notice('run', text.filter(Boolean).join(' '), {
    lead: `${roundName(proof, status)}.`,
    icon: 'play',
  })
}
