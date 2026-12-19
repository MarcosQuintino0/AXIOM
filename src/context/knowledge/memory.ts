/**
 * Opt-in local memory of product facts. Nothing here runs unless a caller passes an explicit
 * folder; the Knowledge store, resolver, `product` entry and authorization stay unchanged.
 */
export { loadLedger, restoreToSandbox, saveLedger, writeBackup } from './memory-backup.js'
export { confirmationGaps, isIndependent } from './memory-binding.js'
export {
  applyRetention,
  canonicalId,
  createLedger,
  reconcileFact,
  recordFact,
  renameFact,
  retireFact,
  setComponent,
} from './memory-ledger.js'
export { parseFact, parseLedger, productKey } from './memory-parse.js'
export type { MemoryCheck, MemoryFact, MemoryLedger } from './memory-types.js'
export { checkFromKnowledge, consultMemory, memoryView } from './memory-view.js'
