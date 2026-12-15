export const inventorySourceKinds = [
  'openapi',
  'backend',
  'frontend',
  'html',
  'test',
  'document',
  'fixture',
] as const

type InventorySourceKind = (typeof inventorySourceKinds)[number]

export interface InventorySource {
  id: string
  kind: InventorySourceKind
  content: string
  path?: string
}

export interface InventorySourceResult {
  id: string
  kind: InventorySourceKind
  path?: string
  contentSha256: string
  status: 'enumerated' | 'partial' | 'unreadable'
  itemCount: number
  notes: string[]
}

export interface InventoryReport {
  schemaVersion: 1
  sources: InventorySourceResult[]
  items: InventoryItem[]
  limitations: string[]
}

export type InventoryItem = InventorySignal & { sourceId: string }

export type ApiOperation = {
  kind: 'api-operation'
  method: string
  path: string
  operationId?: string
} & (
  | { pointer: string; line?: never; syntax?: never }
  | {
      line: number
      syntax: 'document-route' | 'javascript-route' | 'python-route' | 'spring-mapping'
      pointer?: never
    }
)

export type InventorySignal =
  | ApiOperation
  | {
      kind: 'route'
      line: number
      path: string
      syntax: 'jsx-route' | 'path-property' | 'html-link' | 'html-form'
    }
  | { kind: 'screen'; line: number; title: string; syntax: 'html-title' | 'html-heading' }
  | {
      kind: 'test'
      line: number
      title: string
      syntax: string
      mode: 'declared' | 'disabled' | 'focused'
    }
  | {
      kind: 'test-signal'
      line: number
      signal: 'assertion' | 'ui-interaction' | 'api-request'
      syntax: string
    }
  | {
      kind: 'document-item'
      line: number
      title: string
      category: 'heading' | 'acceptance' | 'scenario' | 'step'
    }
  | {
      kind: 'fixture-shape'
      field: (string | null)[]
      valueType: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'
    }

export interface Discovery {
  items: InventorySignal[]
  status: InventorySourceResult['status']
  notes: string[]
}
