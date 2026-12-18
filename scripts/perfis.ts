/**
 * Gera pacotes portáteis de skills (uso e engenharia) a partir da fonte única em `skills/` e `docs/`.
 * Não altera os originais nem transporta permissões do autor (AGENTS.md e políticas de governança).
 * Uso: npx tsx scripts/perfis.ts --saida PASTA_VAZIA_FORA_DO_CHECKOUT [--perfil uso|engenharia|todos]
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export type NomePerfil = 'uso' | 'engenharia'

export const ENGENHARIA = [
  'qa-arquitetura',
  'qa-avaliar-skill',
  'qa-desenvolver',
  'qa-evoluir',
  'qa-qualidade',
] as const

/** Perfis restritos: nunca entram nos pacotes gerados. */
export const SEGURANCA = ['qa-seguranca', 'qa-seguranca-codigo', 'qa-seguranca-relatorio'] as const

export const USO = [
  'qa-atualizar',
  'qa-automatizar',
  'qa-automatizar-api',
  'qa-comparar',
  'qa-coordenar',
  'qa-documentar',
  'qa-explorar',
  'qa-forensics',
  'qa-impacto',
  'qa-inteligencia',
  'qa-investigar',
  'qa-metricas',
  'qa-onboarding',
  'qa-planejar',
  'qa-projeto',
  'qa-regressao',
  'qa-release-notes',
  'qa-reportar',
  'qa-retestar',
  'qa-revisar',
  'qa-test-doctor',
] as const

/** Documentos que carregam regras do autor ou do processo de manutenção. */
const DOCS_SO_ENGENHARIA = ['docs/engenharia/', 'docs/governanca/', 'docs/arquitetura/']
const DOCS_RESTRITOS = ['docs/seguranca/']

/** Encaminhamento repetido para a manutenção do kit; removido apenas no perfil de uso. */
const ENCAMINHAMENTO_MANUTENCAO =
  / ?Para desenvolver o próprio QA Intelligence, siga \[a política do projeto\]\((?:\.\.\/)+AGENTS\.md\)\./gu

const LINK = /(!?)\[([^\]\n]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/gu

export interface Arquivo {
  caminho: string
  sha256: string
  bytes: number
}

export interface Manifesto {
  perfil: NomePerfil
  skills: string[]
  arquivos: Arquivo[]
  encaminhamentosRemovidos: number
  linksDesvinculados: { origem: string; alvo: string }[]
}

const posix = (caminho: string): string => caminho.split(sep).join('/')

/** Confere se todas as skills do catálogo têm exatamente um perfil. */
export function classificar(raiz: string): Record<string, NomePerfil | 'seguranca'> {
  const catalogo = readdirSync(join(raiz, 'skills'), { withFileTypes: true })
    .filter(
      (entrada) =>
        entrada.isDirectory() && existsSync(join(raiz, 'skills', entrada.name, 'SKILL.md')),
    )
    .map((entrada) => entrada.name)
    .sort()
  const mapa: Record<string, NomePerfil | 'seguranca'> = {}
  const grupos: [NomePerfil | 'seguranca', readonly string[]][] = [
    ['uso', USO],
    ['engenharia', ENGENHARIA],
    ['seguranca', SEGURANCA],
  ]
  for (const [perfil, nomes] of grupos) {
    for (const nome of nomes) {
      if (mapa[nome]) throw new Error(`Skill classificada duas vezes: ${nome}`)
      mapa[nome] = perfil
    }
  }
  const orfas = catalogo.filter((nome) => !mapa[nome])
  const ausentes = Object.keys(mapa).filter((nome) => !catalogo.includes(nome))
  if (orfas.length || ausentes.length) {
    throw new Error(
      `Catálogo divergente. Sem perfil: ${orfas.join(', ') || '-'}. Ausentes: ${ausentes.join(', ') || '-'}.`,
    )
  }
  return mapa
}

function permitido(alvo: string, perfil: NomePerfil, skills: readonly string[]): boolean {
  if (alvo.startsWith('skills/')) return skills.includes(alvo.split('/')[1] ?? '')
  if (!alvo.startsWith('docs/')) return false
  if (alvo.startsWith('docs/governanca/')) return false
  if (DOCS_RESTRITOS.some((prefixo) => alvo.startsWith(prefixo))) return false
  if (perfil === 'uso' && DOCS_SO_ENGENHARIA.some((prefixo) => alvo.startsWith(prefixo)))
    return false
  return true
}

function listar(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
    const caminho = join(pasta, entrada.name)
    return entrada.isDirectory() ? listar(caminho) : entrada.isFile() ? [caminho] : []
  })
}

function validarSaida(raiz: string, saida: string): void {
  const relativo = relative(resolve(raiz), resolve(saida))
  if (
    !relativo ||
    (relativo !== '..' && !relativo.startsWith('..' + sep) && !isAbsolute(relativo))
  ) {
    throw new Error('A saída deve ficar fora do checkout.')
  }
  if (existsSync(saida) && readdirSync(saida).length)
    throw new Error('A saída deve ser uma pasta vazia.')
}

function prepararLinks(raiz: string, manifesto: Manifesto, fila: string[]) {
  const { perfil, skills } = manifesto
  const vistos = new Set(fila)

  return (origem: string, texto: string): string => {
    let resultado = texto
    if (perfil === 'uso') {
      resultado = resultado.replace(
        /Para desenvolver o núcleo oficial, use\s+\[qa-desenvolver\]\(\.\.\/qa-desenvolver\/SKILL\.md\)\./gu,
        () => {
          manifesto.encaminhamentosRemovidos += 1
          return 'O pacote de uso não altera o núcleo oficial.'
        },
      )
      resultado = resultado.replace(ENCAMINHAMENTO_MANUTENCAO, () => {
        manifesto.encaminhamentosRemovidos += 1
        return ''
      })
    }
    return resultado.replace(LINK, (completo: string, ...grupos: string[]) => {
      const [, rotulo = '', destino = ''] = grupos
      if (/^(?:[a-z][a-z0-9+.-]*:|#)/iu.test(destino)) return completo
      const [caminho = ''] = destino.split('#')
      const alvo = posix(relative(raiz, resolve(raiz, dirname(origem), decodeURI(caminho))))
      const absoluto = join(raiz, alvo)
      const valido =
        !alvo.startsWith('..') &&
        existsSync(absoluto) &&
        statSync(absoluto).isFile() &&
        permitido(alvo, perfil, skills)
      if (valido) {
        if (!vistos.has(alvo)) {
          vistos.add(alvo)
          fila.push(alvo)
        }
        return completo
      }
      manifesto.linksDesvinculados.push({ origem, alvo })
      return rotulo
    })
  }
}

/** Gera um perfil em `saida`, seguindo os links locais a partir das skills do perfil. */
export function gerarPerfil(raiz: string, perfil: NomePerfil, saida: string): Manifesto {
  classificar(raiz)
  validarSaida(raiz, saida)
  const skills = perfil === 'uso' ? USO : ENGENHARIA
  const manifesto: Manifesto = {
    perfil,
    skills: [...skills],
    arquivos: [],
    encaminhamentosRemovidos: 0,
    linksDesvinculados: [],
  }
  const fila = skills.flatMap((nome) =>
    listar(join(raiz, 'skills', nome)).map((arquivo) => posix(relative(raiz, arquivo))),
  )
  const reescrever = prepararLinks(raiz, manifesto, fila)
  for (let indice = 0; indice < fila.length; indice += 1) {
    const caminho = fila[indice] as string
    const destino = join(saida, caminho)
    mkdirSync(dirname(destino), { recursive: true })
    if (caminho.endsWith('.md'))
      writeFileSync(destino, reescrever(caminho, readFileSync(join(raiz, caminho), 'utf8')))
    else copyFileSync(join(raiz, caminho), destino)
  }

  writeFileSync(join(saida, 'README.md'), leiame(perfil, skills))
  for (const arquivo of listar(saida).sort()) {
    const conteudo = readFileSync(arquivo)
    manifesto.arquivos.push({
      caminho: posix(relative(saida, arquivo)),
      sha256: createHash('sha256').update(conteudo).digest('hex'),
      bytes: conteudo.length,
    })
  }
  const quebrados = verificarLinks(saida)
  if (quebrados.length)
    throw new Error(`Links quebrados no perfil ${perfil}: ${quebrados.join(', ')}`)
  writeFileSync(join(saida, 'perfil.json'), JSON.stringify(manifesto, null, 2) + '\n')
  return manifesto
}

function leiame(perfil: NomePerfil, skills: readonly string[]): string {
  const finalidade =
    perfil === 'uso'
      ? 'Skills operacionais de QA funcional.'
      : 'Skills para desenvolver e avaliar o próprio kit. As regras de integração do repositório de origem não acompanham o pacote.'
  return [
    `# Perfil ${perfil}`,
    '',
    finalidade,
    '',
    'Os produtos investigados e o Git permanecem somente leitura. Cada commit, push ou alteração fora da área de QA exige autorização explícita do usuário para a operação, o repositório e a branch. Este pacote não concede permissões.',
    '',
    ...skills.map((nome) => `- [${nome}](skills/${nome}/SKILL.md)`),
    '',
  ].join('\n')
}

/** Lista os links locais que não resolvem dentro do pacote. */
export function verificarLinks(pasta: string): string[] {
  const quebrados: string[] = []
  for (const arquivo of listar(pasta).filter((caminho) => caminho.endsWith('.md'))) {
    for (const [, , , destino] of readFileSync(arquivo, 'utf8').matchAll(LINK)) {
      if (!destino || /^(?:[a-z][a-z0-9+.-]*:|#)/iu.test(destino)) continue
      const alvo = resolve(dirname(arquivo), decodeURI(destino.split('#')[0] ?? ''))
      const relativo = relative(pasta, alvo)
      if (relativo.startsWith('..') || isAbsolute(relativo) || !existsSync(alvo)) {
        quebrados.push(`${posix(relative(pasta, arquivo))} -> ${destino}`)
      }
    }
  }
  return quebrados
}

function principal(argumentos: string[]): void {
  const valor = (nome: string): string | undefined => {
    const posicao = argumentos.indexOf(nome)
    return posicao >= 0 ? argumentos[posicao + 1] : undefined
  }
  const saida = valor('--saida')
  const escolha = valor('--perfil') ?? 'todos'
  if (!saida || !['uso', 'engenharia', 'todos'].includes(escolha)) {
    throw new Error('Uso: tsx scripts/perfis.ts --saida PASTA [--perfil uso|engenharia|todos]')
  }
  const raiz = fileURLToPath(new URL('..', import.meta.url))
  const perfis: NomePerfil[] = escolha === 'todos' ? ['uso', 'engenharia'] : [escolha as NomePerfil]
  validarSaida(raiz, saida)
  for (const perfil of perfis) {
    const destino = perfis.length > 1 ? join(saida, perfil) : saida
    const manifesto = gerarPerfil(raiz, perfil, destino)
    console.log(
      `${perfil}: ${manifesto.skills.length} skills, ${manifesto.arquivos.length} arquivos, ` +
        `${manifesto.encaminhamentosRemovidos} encaminhamentos removidos, ` +
        `${manifesto.linksDesvinculados.length} links desvinculados -> ${destino}`,
    )
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2))
}
