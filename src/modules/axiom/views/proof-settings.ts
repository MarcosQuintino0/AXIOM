/** Preferences of the evidence, in Configurações. */
import { blockTitle, esc, v2Form } from '../design/components.js'
import { toggle } from '../design/proof.js'
import { plural } from '../format.js'
import { type ProofSettings, settingLimits } from '../proofs/model.js'
import { sizeOf, vaultOf } from './proof-shared.js'
import type { Props } from './props.js'
import { typed } from './setup-parts.js'

type Switch = Exclude<keyof ProofSettings, 'retentionDays' | 'limitMegabytes'>
const switches: readonly [name: Switch, label: string, text: string][] = [
  ['images', 'Imagens das etapas', 'Guarda uma imagem de cada etapa importante.'],
  [
    'video',
    'Vídeo da execução',
    'Mostra o teste sendo feito na tela do produto. Ocupa mais espaço.',
  ],
  [
    'keepPassed',
    'Guardar também o que passou',
    'Desligado, só as falhas ficam com vídeo e imagens.',
  ],
  [
    'apiLog',
    'Requisições da API',
    'Guarda os campos permitidos, sem cabeçalhos ou chaves de acesso.',
  ],
  [
    'recordReproduction',
    'Gravar a repetição da falha',
    'O motor já repete toda falha. Aqui você decide se essa repetição também é gravada.',
  ],
]

const number = (props: {
  name: keyof typeof settingLimits
  label: string
  text: string
  value: string
}) => {
  const [min, max] = settingLimits[props.name]
  const value = Number(props.value)
  const valid = /^\d{1,6}$/.test(props.value.trim()) && value >= min && value <= max
  const error = 'error-' + props.name
  const attrs = valid ? '' : ` aria-invalid="true" aria-describedby="${error}" autofocus`
  const problem = valid
    ? ''
    : `<strong id="${error}">Informe um número inteiro de ${min} a ${max}.</strong>`
  return `<label>${props.label}<input type="number" name="${props.name}" min="${min}" max="${max}" step="1" required value="${esc(props.value)}"${attrs}>${problem}<small>${props.text}</small></label>`
}

/** Empty when this product has no evidence turned on. */
export function proofSettings(props: Props) {
  const vault = vaultOf(props)
  if (!vault) return ''
  const current = vault.settings()
  const kept = typed(props, 'proof-settings')
  const { bytes, limitBytes, files } = vault.usage()
  const fields = switches.map(([name, label, text]) =>
    toggle({ name, label, text, on: kept ? kept.get(name) === '1' : current[name] }),
  )
  const numbers = [
    number({
      name: 'retentionDays',
      label: 'Guardar por quantos dias',
      text: 'Depois disso, vídeos e imagens são apagados. Os dados do teste ficam.',
      value: kept?.get('retentionDays') ?? String(current.retentionDays),
    }),
    number({
      name: 'limitMegabytes',
      label: 'Espaço máximo, em MB',
      text: 'Ao atingir o limite, novos arquivos não são guardados e a prova avisa.',
      value: kept?.get('limitMegabytes') ?? String(current.limitMegabytes),
    }),
  ]
  const form = v2Form({
    csrf: props.key,
    op: 'proof-settings',
    id: '',
    label: 'Salvar preferências',
    icon: 'check',
    kind: 'primary',
    bodyHtml: `${fields.join('')}<div class="v2-numbers">${numbers.join('')}</div>`,
  })
  const use = `${plural(files, 'arquivo', 'arquivos')}, ${sizeOf(bytes)} de ${sizeOf(limitBytes)}`
  return `<section class="v2-surface" id="provas">${blockTitle('files', 'Evidências dos testes', `<small>${files ? use : 'Nenhum arquivo guardado'}</small>`)}<p>Valem para as próximas execuções. A proteção de dados está sempre ligada. Use só dados fictícios e revise imagens e vídeos antes de compartilhar.</p>${form}</section>`
}
