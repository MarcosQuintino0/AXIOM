import type { KnowledgeScope } from '../../context/knowledge/types.js'
import type { Delivery } from '../../contracts/product-map.js'
import type { Mission } from '../../core/types.js'

/** A trusted, local association. Only record enables automatic observation receipts. */
export interface ProductProfile {
  id: string
  workspace: string
  delivery: Delivery
  access: 'read' | 'record'
  integrations: string[]
}

/** Paths and grants bound to one authorized mission before any product lookup. */
export interface ResolvedProduct {
  profile: ProductProfile
  home: string
  root: string
  mission: Mission
  scope: KnowledgeScope
}
