import type { Lang } from '../../../src/modules/security/surface/types.js'
import { load } from '../load.js'
import type { Area } from '../types.js'

type Scan = typeof import('../../../src/modules/security/surface/scan.js')
/** id, language, kind of weakness that must (or must not) be raised, and source. */
type Sample = readonly [string, Lang, string, string]

const DEFECTS: readonly Sample[] = [
  [
    'sql-template',
    'js',
    'sql',
    'const r = await db.query(`SELECT * FROM t WHERE id = ${req.params.id}`)',
  ],
  ['sql-concat', 'js', 'sql', "db.query('SELECT * FROM t WHERE name = ' + req.query.name)"],
  ['sql-variable', 'js', 'sql', "const q = 'SELECT * FROM t WHERE id = ' + id\nawait db.query(q)"],
  ['sql-python', 'py', 'sql', 'cursor.execute(f"SELECT * FROM t WHERE id = {item_id}")'],
  ['command', 'js', 'exec', "execSync('convert ' + req.body.file)"],
  ['path', 'js', 'path', 'res.sendFile(path.join(root, req.params.name))'],
  ['ssrf', 'js', 'ssrf', 'const page = await fetch(req.body.url)'],
  ['redirect', 'js', 'redirect', 'res.redirect(req.query.next)'],
  ['html', 'js', 'xss', 'box.innerHTML = data.comment'],
  ['pickle', 'py', 'deserialization', 'obj = pickle.loads(request.data)'],
  ['mass-assign', 'js', 'massassign', 'await User.create(req.body)'],
  [
    'double-spend',
    'js',
    'race',
    'const wallet = await Wallet.findById(id)\nif (wallet.balance >= value) {\n  wallet.balance -= value\n  await wallet.save()\n}',
  ],
]

const CORRECT: readonly Sample[] = [
  [
    'sql-parameters',
    'js',
    'sql',
    "await db.query('SELECT * FROM t WHERE id = $1', [req.params.id])",
  ],
  [
    'sql-python-parameters',
    'py',
    'sql',
    'cursor.execute("SELECT * FROM t WHERE id = %s", (item_id,))',
  ],
  ['command-fixed', 'js', 'exec', 'const found = /^v(\\d+)$/.exec(tag)'],
  ['path-fixed', 'js', 'path', "res.sendFile(path.join(__dirname, 'index.html'))"],
  ['fetch-fixed', 'js', 'ssrf', "const list = await fetch('/api/items')"],
  ['redirect-fixed', 'js', 'redirect', "res.redirect('/login')"],
  ['text-content', 'js', 'xss', 'box.textContent = data.comment'],
  ['yaml-safe', 'py', 'deserialization', 'config = yaml.safe_load(text)'],
  ['chosen-fields', 'js', 'massassign', 'await User.create({ name: req.body.name })'],
  ['commented-code', 'js', 'exec', '// execSync(req.body.file)'],
  [
    'locked-spend',
    'js',
    'race',
    'await db.transaction(async (tx) => {\n  const wallet = await tx.findById(id)\n  wallet.balance -= value\n  await tx.save(wallet)\n})',
  ],
]

/** Static map of weaknesses in source code, as used by `qa seguranca`. */
export const codeSecurity: Area = {
  name: 'Fraquezas no código',
  async cases(root) {
    const { scanFile } = await load<Scan>(root, 'src/modules/security/surface/scan.ts')
    const hits = ([id, lang, , text]: Sample) =>
      scanFile({ path: id + '.' + lang, lang, text, lines: text.split('\n'), isTest: false }, {})
    return [
      ...DEFECTS.map((sample) => ({
        id: sample[0],
        defect: true,
        check: () => Number(hits(sample).some((hit) => hit.kind === sample[2])),
      })),
      ...CORRECT.map((sample) => ({
        id: sample[0],
        defect: false,
        // Other leads of the map are not alarms: only the named weakness would be wrong.
        check: () => Number(!hits(sample).some((hit) => hit.kind === sample[2])),
      })),
    ]
  },
}
