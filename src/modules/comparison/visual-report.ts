import { requireThat as check } from '../../core/shared/assertions.js'
import { decodeScreenshot, pixelDiff, type Screenshot } from '../../tools/visual-diff.js'
import type { ComparisonExecution, ExecutionGroups } from '../compare-records.js'
import { readArtifact } from './artifacts.js'
import {
  type ComparisonCheck,
  type ComparisonInput,
  type ComparisonRule,
  type Verdict,
  verdict,
  type VisualEvidence,
  type VisualOptions,
} from './assessment.js'

interface Frame {
  image: Screenshot
  hash: string
}

interface Captures {
  baseline: Frame[]
  candidate: Frame[]
}

function captureGroups(
  groups: ExecutionGroups,
  directory: string,
  screenshotCache: Map<string, Screenshot>,
): Captures {
  const imageFor = (execution: ComparisonExecution) => {
    check(
      execution.result?.status === 'passed',
      'Uma das capturas pertence a uma execução incompleta',
    )
    const receipt = execution.artifacts?.screenshot
    check(receipt, 'Captura ausente em uma das repetições')
    let image = screenshotCache.get(receipt.hash)
    if (!image) {
      image = decodeScreenshot(readArtifact(directory, receipt))
      screenshotCache.set(receipt.hash, image)
    }
    return { image, hash: receipt.hash }
  }
  return { baseline: groups[0].map(imageFor), candidate: groups[1].map(imageFor) }
}

function measureFrames(
  { baseline, candidate }: Captures,
  { channelTolerance, region }: VisualOptions,
  id: string,
  saveDiff: ComparisonInput['saveDiff'],
): VisualEvidence {
  const [firstBaseline] = baseline
  const [firstCandidate] = candidate
  check(firstBaseline && firstCandidate, 'Captura ausente em uma das repetições')
  const measure = (
    first: Frame,
    second: Frame,
    options: { details?: boolean; image?: boolean } = {},
  ) => pixelDiff(first.image, second.image, { channelTolerance, region, ...options })
  const noise = (group: Frame[]) =>
    Math.max(
      0,
      ...group.flatMap((a, i) => group.slice(i + 1).map((b) => measure(a, b).metrics.pixelRatio)),
    )
  const baselineNoise = noise(baseline),
    candidateNoise = noise(candidate)
  const { metrics, png } = measure(firstBaseline, firstCandidate, { details: true, image: true })
  const cross = baseline.flatMap((a, i) =>
    candidate.map((b, j) => (i || j ? measure(a, b).metrics.pixelRatio : metrics.pixelRatio)),
  )
  const lowest = Math.min(...cross),
    highest = Math.max(...cross)
  return {
    ...metrics,
    baselineNoise,
    candidateNoise,
    crossPixelRatio: { min: lowest, max: highest },
    baselineHash: firstBaseline.hash,
    candidateHash: firstCandidate.hash,
    difference: png ? saveDiff?.(id, png) : undefined,
  }
}

function approvedFrames({ baseline, candidate }: Captures, rule: ComparisonRule) {
  return (
    baseline.every((frame) => frame.hash === rule.baseline) &&
    candidate.every((frame) => frame.hash === rule.candidate)
  )
}

function assessFrames(
  captures: Captures,
  { maxChangedRatio, maxNoiseRatio }: VisualOptions,
  evidence: VisualEvidence,
  rule: ComparisonRule | undefined,
): Verdict {
  const {
    baselineNoise,
    candidateNoise,
    crossPixelRatio: { min: lowest, max: highest },
  } = evidence
  if (
    baselineNoise > maxNoiseRatio ||
    candidateNoise > maxNoiseRatio ||
    (lowest <= maxChangedRatio && highest > maxChangedRatio)
  ) {
    return verdict('inconclusive', 'A variação entre capturas impede uma conclusão visual')
  }
  if (rule?.expectation === 'change') {
    return approvedFrames(captures, rule) && lowest > maxChangedRatio
      ? verdict('expected-change', 'As capturas reproduziram a mudança visual aprovada')
      : verdict('inconclusive', 'As capturas não correspondem à mudança visual aprovada')
  }
  if (highest <= maxChangedRatio) return verdict('unchanged', 'Capturas dentro da tolerância')
  return rule?.expectation === 'preserve'
    ? verdict('regression', 'Diferença visual reproduzida acima da tolerância')
    : verdict('inconclusive', 'Diferença visual reproduzida sem regra de preservação')
}

/** Distinguish a persistent visual change from noise across repeated captures. */
export function visualReport(
  { groups, directory, saveDiff }: ComparisonInput,
  item: ComparisonCheck,
  screenshotCache: Map<string, Screenshot>,
) {
  check(item.visual && directory, 'Configuração visual ausente')
  const captures = captureGroups(groups, directory, screenshotCache)
  const evidence = measureFrames(captures, item.visual, item.id, saveDiff)
  const assessment = assessFrames(captures, item.visual, evidence, item.rule)
  return { ...assessment, source: item.rule?.source, visual: evidence }
}
