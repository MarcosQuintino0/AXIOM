import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Secrets } from '../../src/modules/axiom/zoho/link.js'
import { zohoVault } from '../../src/modules/axiom/zoho/vault.js'
import { dpapi } from '../../src/modules/axiom/zoho/vault-dpapi.js'
import {
  type Cipher,
  protectedVault,
  VaultError,
} from '../../src/modules/axiom/zoho/vault-store.js'

const secrets: Secrets = {
  clientId: '1000.SYNTHETIC-CLIENT',
  clientSecret: 'synthetic-secret-value',
  refreshToken: '1000.synthetic.refresh',
}
const windows = process.platform === 'win32'

function area(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-vault-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

const flip = (data: Buffer) => Buffer.from(data.map((byte) => byte ^ 0xa5))
/** Reversible double that, like DPAPI, refuses a different scope. */
const double: Cipher = {
  protect: async (plain, scope) => Buffer.concat([scope, flip(plain)]),
  unprotect: async (sealed, scope) => {
    if (!sealed.subarray(0, 32).equals(scope)) throw new Error('wrong scope')
    return flip(sealed.subarray(32))
  },
}
/** Double that ignores the scope, so only the product inside the content can refuse. */
const unscoped: Cipher = {
  protect: async (plain) => flip(plain),
  unprotect: async (sealed) => flip(sealed),
}

/** Assert a fixed error with no secret, path or original cause attached. */
function safe(folder: string, message: RegExp) {
  return (error: unknown) => {
    assert.ok(error instanceof VaultError)
    assert.match(error.message, message)
    assert.equal(error.cause, undefined)
    for (const hidden of [...Object.values(secrets), folder])
      assert.ok(!`${error.stack} ${JSON.stringify(error)}`.includes(hidden))
    return true
  }
}

test('a saved connection returns intact and its file has no readable secret', async (t) => {
  const folder = join(area(t), 'panel')
  const vault = protectedVault(folder, 'shop', double)
  assert.equal(await vault.read(), undefined)
  await vault.save({ ...secrets, extra: 'ignored' } as Secrets)
  assert.deepEqual(await vault.read(), secrets)
  assert.deepEqual(await protectedVault(folder, 'shop', double).read(), secrets)
  assert.deepEqual(readdirSync(folder), ['zoho-shop.vault'])
  const content = readFileSync(join(folder, 'zoho-shop.vault'), 'latin1')
  for (const value of Object.values(secrets)) assert.ok(!content.includes(value))
  assert.equal(JSON.stringify(vault), '{}')
})

test('saving again replaces the connection of that product only', async (t) => {
  const folder = area(t)
  const shop = protectedVault(folder, 'shop', double)
  const other = protectedVault(folder, 'other', double)
  await shop.save(secrets)
  await other.save({ ...secrets, clientId: 'other-client' })
  await shop.save({ ...secrets, refreshToken: 'renewed' })
  assert.equal((await shop.read())?.refreshToken, 'renewed')
  assert.equal((await other.read())?.clientId, 'other-client')
  await shop.clear()
  assert.equal(await shop.read(), undefined)
  assert.equal((await other.read())?.clientId, 'other-client')
})

test('folders and products that could leave the private folder are refused', (t) => {
  const folder = area(t)
  for (const id of ['', '..', '../shop', 'a/b', 'a\\b', 'Shop', 'a--b', 'a\n', 'a'.repeat(41)])
    assert.throws(() => zohoVault(folder, id), /Produto inválido/)
  assert.throws(() => zohoVault(folder, 7 as unknown as string), /Produto inválido/)
  for (const root of ['', 'relative', folder + '\0', 7 as unknown as string])
    assert.throws(() => zohoVault(root, 'shop'), /Pasta/)
})

test('invalid connection data is refused before anything is written', async (t) => {
  const folder = area(t)
  const vault = protectedVault(folder, 'shop', double)
  const invalid: unknown[] = [undefined, [], {}, { ...secrets, clientId: 7 }]
  for (const value of ['', 'two words', 'line\nbreak', 'é', 'x'.repeat(4097)])
    invalid.push({ ...secrets, clientSecret: value })
  for (const data of invalid)
    await assert.rejects(vault.save(data as Secrets), safe(folder, /Dados.*inválidos/))
  assert.deepEqual(readdirSync(folder), [])
})

test('a file moved from another product is refused by the scope and by its content', async (t) => {
  for (const [cipher, message] of [
    [double, /abrir a conexão/],
    [unscoped, /outro produto/],
  ] as const) {
    const folder = area(t)
    await protectedVault(folder, 'shop', cipher).save(secrets)
    renameSync(join(folder, 'zoho-shop.vault'), join(folder, 'zoho-other.vault'))
    await assert.rejects(protectedVault(folder, 'other', cipher).read(), safe(folder, message))
  }
})

test('damaged, oversized, linked or non-file entries are refused', async (t) => {
  const folder = area(t)
  const file = join(folder, 'zoho-shop.vault')
  const vault = protectedVault(folder, 'shop', unscoped)
  const header = 'AXIOM-ZOHO-1\n'
  const refused = () => assert.rejects(vault.read(), safe(folder, /Arquivo.*inválido/))
  for (const content of ['', header, 'another format with content', 'x'.repeat(70_000)]) {
    writeFileSync(file, content)
    await refused()
  }
  writeFileSync(file, header + 'not json')
  await assert.rejects(vault.read(), safe(folder, /abrir a conexão/))
  for (const value of [[], { product: 'shop' }]) {
    writeFileSync(
      file,
      Buffer.concat([Buffer.from(header), flip(Buffer.from(JSON.stringify(value)))]),
    )
    await assert.rejects(vault.read(), VaultError)
  }
  await vault.save(secrets)
  linkSync(file, join(folder, 'copy'))
  await refused()
  rmSync(file)
  mkdirSync(file)
  await refused()
  await assert.rejects(vault.clear(), safe(folder, /remover/))
})

test('a failed save keeps the previous connection and leaves no draft', async (t) => {
  const folder = area(t)
  const vault = protectedVault(folder, 'shop', double)
  await vault.save(secrets)
  const broken = (protect: Cipher['protect']) =>
    protectedVault(folder, 'shop', { ...double, protect }).save(secrets)
  await assert.rejects(
    broken(async (plain) => {
      throw new Error(`${folder} ${plain.toString()}`)
    }),
    safe(folder, /salvar/),
  )
  for (const size of [0, 70_000])
    await assert.rejects(
      broken(async () => Buffer.alloc(size)),
      safe(folder, /proteger/),
    )
  assert.deepEqual(await vault.read(), secrets)
  assert.deepEqual(readdirSync(folder), ['zoho-shop.vault'])
})

test('a target that cannot be replaced discards the encrypted draft', async (t) => {
  const folder = area(t)
  mkdirSync(join(folder, 'zoho-shop.vault', 'inside'), { recursive: true })
  const vault = protectedVault(folder, 'shop', double)
  await assert.rejects(vault.save(secrets), safe(folder, /salvar/))
  assert.deepEqual(readdirSync(folder), ['zoho-shop.vault'])
})

test('clearing accepts a missing folder, removes old drafts and preserves neighbours', async (t) => {
  const folder = area(t)
  await protectedVault(join(folder, 'absent'), 'shop', double).clear()
  const keep = [
    'products.json',
    'zoho-shop-two.vault',
    'zoho-shop.vault.txt',
    'zoho-shop.vault.old.tmp',
  ]
  for (const name of [
    ...keep,
    'zoho-shop.vault',
    'zoho-shop.vault.cea57db5-f736-49ad-8a71-46d2cfdb1d2c.tmp',
  ])
    writeFileSync(join(folder, name), 'synthetic')
  await protectedVault(folder, 'shop', double).clear()
  assert.deepEqual(readdirSync(folder).sort(), keep.sort())
})

test('clearing a path that is not a folder fails with a fixed message', async (t) => {
  const file = join(area(t), 'plain')
  writeFileSync(file, 'synthetic')
  await assert.rejects(protectedVault(file, 'shop', double).clear(), safe(file, /remover/))
})

test('operations on one product run in call order, even across vault objects', async (t) => {
  const folder = area(t)
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  const slow = protectedVault(folder, 'shop', {
    ...double,
    protect: async (plain, scope) => {
      await gate
      return double.protect(plain, scope)
    },
  })
  const other = protectedVault(folder, 'shop', double)
  const data = { ...secrets }
  const saved = slow.save(data)
  data.clientId = 'changed-after-the-call'
  const seen = other.read()
  const cleared = other.clear()
  release()
  await Promise.all([saved, cleared])
  assert.deepEqual(await seen, secrets)
  assert.equal(await other.read(), undefined)
})

async function verifyUnsupportedHost(folder: string) {
  const vault = zohoVault(folder, 'shop')
  assert.equal(await vault.read(), undefined)
  await assert.rejects(vault.save(secrets), safe(folder, /só está disponível no Windows/))
  assert.deepEqual(readdirSync(folder), [])
  await protectedVault(folder, 'shop', double).save(secrets)
  await assert.rejects(vault.read(), safe(folder, /só está disponível no Windows/))
  await vault.clear()
  assert.equal(existsSync(join(folder, 'zoho-shop.vault')), false)
}

test('native vault protects and reopens only on Windows and rejects unprotected storage elsewhere', async (t) => {
  const folder = area(t)
  if (!windows) return verifyUnsupportedHost(folder)
  // Simulate an inherited pipe handle. Protection must finish even without EOF.
  const openPipe = dpapi({
    launch: (exe, args, options) => {
      const child = spawn(exe, args, options)
      const input = child.stdin
      assert.ok(input)
      t.mock.method(input, 'end', (data: Buffer) => {
        input.write(data)
        return input
      })
      return child
    },
  })
  const file = join(folder, 'zoho-shop.vault')
  const vault = zohoVault(folder, 'shop')
  assert.equal(await vault.read(), undefined)
  await protectedVault(folder, 'shop', openPipe).save(secrets)
  assert.deepEqual(await vault.read(), secrets)
  const sealed = readFileSync(file)
  for (const value of Object.values(secrets)) {
    assert.ok(!sealed.includes(value))
    assert.ok(!sealed.includes(Buffer.from(value, 'utf16le')))
  }
  // Same bytes under another product: only the DPAPI entropy can refuse them this way.
  writeFileSync(join(folder, 'zoho-other.vault'), sealed)
  await assert.rejects(zohoVault(folder, 'other').read(), safe(folder, /proteção de dados/))
  sealed[sealed.length - 1]! ^= 1
  writeFileSync(file, sealed)
  await assert.rejects(vault.read(), safe(folder, /proteção de dados/))
  await vault.clear()
  assert.equal(await vault.read(), undefined)
})
