import { DatabaseSync } from 'node:sqlite'

type Fault = 'none' | 'closed' | 'rounding' | 'duplicate'
function amount(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value))
    throw Error('Expected integer amount')
  return value
}

/** Synthetic two-unit order, paid in cents. Reopen the same QA database to inspect persisted effects. */
export function settlement(file: string, fault: Fault = 'none') {
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE IF NOT EXISTS sale(id INTEGER PRIMARY KEY, paid INTEGER, sealed INTEGER, returned INTEGER, stock INTEGER);
 INSERT OR IGNORE INTO sale VALUES(1,0,0,0,10);
 CREATE TABLE IF NOT EXISTS ledger(operation TEXT PRIMARY KEY, period INTEGER, cents INTEGER);`)

  function state() {
    const row = db.prepare('SELECT * FROM sale WHERE id=1').get()
    if (!row) throw Error('Missing sale')
    const total = (period: number) =>
      amount(
        db.prepare('SELECT COALESCE(SUM(cents),0) AS total FROM ledger WHERE period=?').get(period)
          ?.total,
      )
    return {
      paid: Boolean(row.paid),
      closed: Boolean(row.sealed),
      returned: amount(row.returned),
      stock: amount(row.stock),
      current: total(1),
      next: total(2),
    }
  }

  function apply(operation: string) {
    const before = state()
    const post = db.prepare('INSERT INTO ledger VALUES(?,?,?)')
    if (operation === 'pay' && !before.paid) {
      db.exec('UPDATE sale SET paid=1,stock=stock-2 WHERE id=1')
      post.run(operation, 1, 101)
    } else if (operation === 'close' && before.paid && !before.closed) {
      db.exec('UPDATE sale SET sealed=1 WHERE id=1')
      post.run(operation, 1, 0)
    } else if (operation.startsWith('return-') && before.paid && before.returned < 2) {
      db.exec('UPDATE sale SET returned=returned+1,stock=stock+1 WHERE id=1')
      const period = before.closed && fault !== 'closed' ? 2 : 1
      const reversal = before.returned === 0 || fault === 'rounding' ? 51 : 50
      post.run(operation, period, -reversal)
    } else throw Error('Invalid transition')
  }

  function execute(command: unknown) {
    if (command === 'view') return state()
    if (
      command !== 'pay' &&
      command !== 'close' &&
      command !== 'return-1' &&
      command !== 'return-2'
    )
      throw Error('Invalid action')
    db.exec('BEGIN IMMEDIATE')
    try {
      const duplicate = db.prepare('SELECT operation FROM ledger WHERE operation=?').get(command)
      if (!duplicate) apply(command)
      else if (fault === 'duplicate' && command.startsWith('return-'))
        db.exec('UPDATE sale SET stock=stock+1 WHERE id=1')
      const result = state()
      db.exec('COMMIT')
      return result
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
    }
  }
  return { execute, close: () => db.close() }
}

/** Serve through an intercepted browser route in an isolated test, without external traffic. */
export const counterPage = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Settlement lab</title><style>body{color:#e0f2ff;background:#0e1826;font:18px system-ui;margin:5vw}button,output{display:inline-block;color:inherit;background:#20354d;border:1px solid #789;padding:12px;margin:6px;border-radius:8px}output{display:block}</style>
<h1>Settlement lab</h1><p>Two units · commission 101 cents</p>
<button>pay</button><button>close</button><button>return-1</button><button>return-2</button>
<output aria-live="polite"></output><script>
const output=document.querySelector('output')
async function execute(command) {
const buttons=document.querySelectorAll('button')
buttons.forEach(button=>button.disabled=true)
try{
 const response=await fetch('/action',{method:'POST',body:command})
 output.textContent=await response.text()
}finally{buttons.forEach(button=>button.disabled=false)}
}
document.querySelectorAll('button').forEach(button=>button.onclick=()=>execute(button.textContent))
execute('view')
</script></html>`
