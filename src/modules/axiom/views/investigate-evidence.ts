/** Evidence of one accusation: the marked picture, what was compared, the steps and the videos. */
import { esc, href, lucide, mark, sideBySide } from '../design/components.js'
import { film, moments } from '../design/proof.js'
import { block, disclosure } from '../design/v2-detail.js'
import { plural } from '../format.js'
import { type Defect, type Evidence, originText } from '../investigate/report.js'
import { lostText, oldStep, type StepGroup, stepGroups } from '../investigate/report-text.js'

const longest = 600
/** A value of the record for a person. Text stays as the product answered it. */
export function shown(value: unknown): string {
  if (value === undefined || value === null) return 'nada'
  if (typeof value === 'boolean') return value ? 'sim' : 'não'
  const text = typeof value === 'string' ? value : (JSON.stringify(value, undefined, 1) ?? 'nada')
  if (!text) return 'texto vazio'
  return text.length > longest ? `${text.slice(0, longest)}…` : text
}

interface MediaFile {
  file: string
  src: string
  label: string
  video: boolean
}

/** The name of the folder says which version the browser was showing. */
function mediaOf(id: string, files: readonly string[]): MediaFile[] {
  return files.map((file) => {
    const delivered = !/-anterior-\d+\/[^/]+$/.test(file)
    const video = file.endsWith('.webm')
    const number = /(\d+)\.\w+$/.exec(file)?.[1] ?? ''
    const version = delivered ? 'versão entregue' : 'versão anterior'
    return {
      file,
      src: href('investigate-file', { id, file }),
      label: `${video ? 'Vídeo' : 'Tela'} ${number}, ${version}`,
      video,
    }
  })
}

function mainPicture({ src, label }: MediaFile, title: string) {
  return `<figure class="v2-stage"><a class="v2-zoom" href="${esc(src)}" target="_blank" rel="noopener" aria-label="${esc(`Abrir em tamanho real: ${label}`)}"><img src="${esc(src)}" alt="${esc(`${title}. ${label}`)}" width="1280" height="800"></a><figcaption><strong>${esc(label)}</strong><span class="v2-fine">${lucide('search', 14)} Clique para ampliar</span></figcaption></figure>`
}

const clip = ({ src, label }: MediaFile) =>
  `<figure class="v2-stage"><video controls playsinline preload="metadata" aria-label="${esc(label)}" src="${esc(src)}" width="1280" height="800"></video><figcaption><strong>${esc(label)}</strong></figcaption></figure>`

function clips(name: string, label: string, videos: readonly MediaFile[]) {
  if (!videos.length) return ''
  const films = `<div class="v2-clips">${videos.map(clip).join('')}</div>`
  return disclosure({ id: name, label, kind: 'more' }, films)
}

/** The film of the problem, and then everything else of the test, closed until the person asks. */
function otherMedia(
  name: string,
  media: readonly MediaFile[],
  { picture, video }: Pick<Evidence, 'picture' | 'video'> = {},
) {
  const films = media.filter((it) => it.video)
  const own = films.filter(({ file }) => file === video)
  const others = films.filter(({ file }) => file !== video)
  const pictures = media.filter((it) => !it.video && it.file !== picture)
  const frames = pictures.map(({ src, label }) => ({
    href: src,
    label,
    image: src,
    current: false,
  }))
  return (
    clips(`${name}-video`, 'Ver o vídeo do problema', own) +
    clips(
      `${name}-videos`,
      own.length ? `Outros vídeos do teste (${others.length})` : 'Ver o vídeo do teste',
      others,
    ) +
    (frames.length
      ? disclosure(
          {
            id: `${name}-telas`,
            label: `${picture ? 'Outras telas' : 'Telas'} (${frames.length})`,
            kind: 'more',
          },
          film(frames),
        )
      : '')
  )
}

/** Everything that one test recorded on the screen, or empty when it only used the API. */
export const recordedMedia = (id: string, name: string, files: readonly string[]) =>
  otherMedia(name, mediaOf(id, files))

/** Whether the previous version already had the same result, in one sentence. */
function beforeText({ before, after, wanted }: Evidence) {
  if (before === undefined) return ''
  const [old, now, right] = [before, after, wanted].map((value) => JSON.stringify(value))
  if (old === right) return `Na versão anterior estava certo: ${shown(before)}.`
  if (old === now) return 'Na versão anterior o resultado já era este.'
  return `Na versão anterior era: ${shown(before)}.`
}

const shortList = 6
function stepLine({ label, who, sent, old, times, answers }: StepGroup) {
  const answered = answers
    .filter(({ status }) => status !== undefined)
    .map((answer) => `${answer.status}${times > 1 ? ` (${answer.times})` : ''}`)
  const again = times > 1 ? `, ${times} vezes` : ''
  const result = answered.length ? ` → ${answered.join(', ')}` : ''
  return {
    label: `${label}${who && ` como ${who}`}${old ? `, ${oldStep}` : ''}${again}${result}`,
    notes: sent === undefined || sent === null ? [] : [`Enviado: ${shown(sent)}`],
  }
}

/** Equal steps in a row are one line, because a test may repeat the same request dozens of times. */
function stepsOf(name: string, { steps }: Evidence) {
  const groups = stepGroups(steps)
  if (!groups.length) return ''
  const list = moments(groups.map(stepLine))
  if (groups.length <= shortList) return `<h3>Como repetir</h3>${list}`
  const label = `Como repetir (${plural(groups.length, 'passo', 'passos')})`
  return disclosure({ id: `${name}-passos`, label, kind: 'more' }, list)
}

function comparison({ proofs: [{ check }] }: Defect, evidence: Evidence) {
  const { wanted, after } = evidence
  const before = beforeText(evidence)
  return `<h3>${esc(sentence(check || evidence.title))}</h3>${sideBySide(shown(wanted), shown(after), true)}${before && `<p class="v2-literal">${esc(before)}</p>`}`
}

/** A sentence of the investigator begins as the other titles of the page. */
const sentence = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1)

const origins = {
  entrega: ['fail', 'circle-alert'],
  antes: ['idle', 'history'],
  mudou: ['warn', 'circle-help'],
  indeterminada: ['warn', 'circle-help'],
} as const

function originMark(defect: Defect) {
  const [tone, icon] = origins[defect.origin]
  return mark(tone, icon, sentence(originText(defect)))
}

const ruleOf = ({ rule, source }: Defect) =>
  rule
    ? `<div class="v2-rule"><p class="v2-literal"><strong>Regra:</strong> ${esc(rule)}</p>${source && `<small>${esc(source)}</small>`}</div>`
    : ''

const lostIn = ({ lost }: Defect) =>
  lost.length
    ? `<h3>${lostText}</h3><ul>${lost.map((it) => `<li class="v2-literal">${esc(it)}</li>`).join('')}</ul>`
    : ''

/** One accusation with everything that proves it. The picture comes before the details. */
export function defectBlock(id: string, defect: Defect, name: string) {
  const { title, effect, asked, evidence } = defect
  const media = evidence ? mediaOf(id, evidence.files) : []
  const main = media.find(({ file }) => file === evidence?.picture)
  return block(
    { id: name, icon: 'bug', title, asideHtml: originMark(defect) },
    `<p class="v2-finding v2-literal">${esc(effect)}</p>`,
    asked ? '<p class="v2-quiet">Faz parte do que o pedido exige.</p>' : '',
    main ? mainPicture(main, title) : '',
    evidence ? comparison(defect, evidence) : '<p>O registro desta prova não foi encontrado.</p>',
    ruleOf(defect),
    lostIn(defect),
    evidence ? stepsOf(name, evidence) : '',
    otherMedia(name, media, evidence),
  )
}
