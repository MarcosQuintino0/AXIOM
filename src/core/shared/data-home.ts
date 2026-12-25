import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Private data folder of this user: the lab queue, the panel history and the measurements.
 * A computer that only has the folder of the former name keeps using it, so nothing is lost or
 * split in two until the owner renames it.
 */
export function dataHome(user = homedir()) {
  const current = join(user, '.axiom')
  const former = join(user, '.qa-intelligence')
  return existsSync(current) || !existsSync(former) ? current : former
}
