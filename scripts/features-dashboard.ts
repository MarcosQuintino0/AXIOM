import { exportFeatures } from './observatory/features/output.js'

const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && args[0] !== '--check'))
  throw new Error('Usage: npm run funcionalidades [-- --check]')
console.log(exportFeatures(process.cwd(), args[0] === '--check'))
