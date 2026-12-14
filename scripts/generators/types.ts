export type ComponentKind = 'skill' | 'tool' | 'module' | 'integration'
export type Files = Record<string, string>

// This marker belongs in unfinished entry points, outside the active component catalog.
export const draftMarker = ['QA', 'SCAFFOLD', 'INCOMPLETE'].join('_')
