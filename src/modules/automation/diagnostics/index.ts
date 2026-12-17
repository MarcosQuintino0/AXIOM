import { boundedText, safeRelative, scopedPath } from '../../../context/safety.js'
import { requireThat } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { strictJson } from '../json.js'
import { diagnoseDoctor } from './doctor.js'
import { diagnoseForensics } from './forensics.js'
import { requireDoctorInput, requireForensicsInput } from './validation.js'

const maxManifestBytes = 16 * 1024 * 1024

/** Analyze one declared synthetic evidence manifest without editing or executing the product. */
export async function diagnosticsCommand(root: string, args: string[]) {
  const [mode, argument] = args
  requireThat(
    args.length === 2 && (mode === 'doctor' || mode === 'forensics'),
    'Expected automation doctor|forensics FILE.json',
  )
  const file = safeRelative(argument)
  requireThat(file && file.endsWith('.json'), 'Expected a workspace-relative JSON manifest')
  const raw = await boundedText(await scopedPath(root, file), maxManifestBytes)
  const manifest = strictJson(raw)
  const input = { file, sha256: digest(raw) }
  if (mode === 'doctor') {
    requireDoctorInput(manifest)
    return { mode: 'doctor' as const, input, ...diagnoseDoctor(manifest) }
  }
  requireForensicsInput(manifest)
  return { mode: 'forensics' as const, input, ...diagnoseForensics(manifest) }
}
