import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r', '')

test('package, root lock entry, changelog and displayed cycle identify the same version', () => {
  const { version } = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(dev|rc)\.[1-9]\d*)?$/)
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  assert.ok(
    read('CHANGELOG.md')
      .split('\n')
      .find((line) => line.startsWith('## '))
      ?.startsWith('## ' + version + ' · '),
  )
  assert.ok(read('README.md').includes('**' + version + '**'))
})

test('decision records have unique IDs, a lifecycle, a rationale and a discoverable link', () => {
  const dir = 'docs/arquitetura/decisoes/'
  const index = read(dir + 'README.md')
  const files = readdirSync(dir).filter((name) => name.endsWith('.md') && name !== 'README.md')
  assert.ok(files.includes('0001-integracao.md'))
  const seen = new Set<string>()
  for (const file of files) {
    assert.match(file, /^\d{4}-[a-z0-9-]+\.md$/)
    const numbered = !/^\d{4}-\d{2}-\d{2}-/.test(file)
    const id = numbered ? file.slice(0, 4) : file.slice(0, -3)
    assert.ok(!seen.has(id), 'Duplicate ADR ' + id)
    seen.add(id)
    const body = read(dir + file)
    // Dated records stay out of the index, so two branches never edit the same table.
    if (numbered) assert.ok(index.includes('](' + file + ')'), file)
    assert.ok(body.startsWith('# ' + id + ' · '), file)
    assert.match(body, /^Estado · (Proposta|Aceita|Rejeitada|Substituída) · \d{4}-\d{2}-\d{2}$/m)
    for (const section of ['Contexto', 'Decisão', 'Consequências']) {
      const content = body.split('\n## ' + section + '\n\n')[1]?.split('\n## ')[0]
      assert.ok(content?.trim(), file + ' / ' + section)
    }
  }
})
