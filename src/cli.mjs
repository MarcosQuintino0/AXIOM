#!/usr/bin/env node
// Compatibility entry point for existing skill instructions and external scripts.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCli } from '../dist/cli.js'

export { cli, main } from '../dist/cli.js'
if (import.meta.main ?? resolve(process.argv[1] || '') === fileURLToPath(import.meta.url))
  await runCli()
