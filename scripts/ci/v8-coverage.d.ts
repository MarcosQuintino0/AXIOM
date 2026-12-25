// The library that c8 itself uses to merge process coverage ships without types.
declare module '@bcoe/v8-coverage' {
  export interface ProcessCov {
    result: { scriptId: string; url: string; functions: unknown[] }[]
  }
  export function mergeProcessCovs(processCovs: readonly ProcessCov[]): ProcessCov
}
