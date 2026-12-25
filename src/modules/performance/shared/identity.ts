import { digest } from '../../../core/shared/hash.js'
import { versionDigest } from './fingerprint.js'
import { BASELINE_VERSION, type LoadedPerformanceMission } from './mission.js'

/** What a reviewer pins when a knowledge link is written for one mission. */
export interface MissionIdentity {
  missionDigest: string
  originalDigest: string
}

/** Full digests of the validated mission and of the read-only original version. */
export function missionIdentity(loaded: LoadedPerformanceMission): MissionIdentity {
  return {
    missionDigest: digest(JSON.stringify(loaded.mission)),
    originalDigest: digest(JSON.stringify(versionDigest(loaded, BASELINE_VERSION))),
  }
}
