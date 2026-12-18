import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/** Verify the package in a private sibling before copying without replacing concurrent files. */
export function stagePackage<T>(output: string, build: (stage: string) => T): T {
  const parent = dirname(resolve(output))
  mkdirSync(parent, { recursive: true })
  const stage = mkdtempSync(join(parent, '.qa-profile-'))
  try {
    const result = build(stage)
    cpSync(stage, output, { recursive: true, errorOnExist: true, force: false })
    return result
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}
