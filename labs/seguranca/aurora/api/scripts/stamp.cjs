// Writes build metadata consumed by the health endpoint.
const fs = require('node:fs');
const path = require('node:path');
const minimist = require('minimist');

const args = minimist(process.argv.slice(2));
const meta = { version: require('../package.json').version, channel: args.channel || 'local' };
const outDir = path.join(__dirname, '..', 'dist');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'build.json'), JSON.stringify(meta) + '\n');
