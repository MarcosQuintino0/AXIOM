import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'

import { Gallery, type GallerySource } from '../../src/modules/axiom/zoho/gallery.js'
import { gallerySource, rememberDescription } from '../../src/modules/axiom/zoho/gallery-source.js'
import { attachmentsOf } from '../../src/modules/axiom/zoho/sprints-details.js'

const board = {
  team: { name: 'Team', workspace: 'example', id: '501' },
  project: { name: 'Project', id: '31', number: 2 },
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const source: GallerySource = {
  target: { workspace: 'example', projectNo: '2', itemNo: '101', itemId: '31' },
  pictures: [
    { kind: 'inline', id: hash('first'), label: 'First' },
    { kind: 'attachment', id: hash('second'), label: 'Second' },
  ],
}
const emptyDriver = {
  loginMedia: async () => {},
  readMedia: async () => [],
  forgetMedia: async () => {},
}

test('a gallery accepts only supported pictures of this item and discards addresses', () => {
  const images = ['One', 'Two']
  const url = 'https://download-accl.zoho.com/download?x-service=EX&amp;event-id=first_detail'
  rememberDescription(
    images,
    `<img src="${url}"><img src="https://elsewhere.test/"><img><img src='${url}'>`,
  )
  const one = { TASK_ID: '31', SIZE: '123', FILENAME: 'check.jpg', RESOURCE_ID: 'second' }
  const files = [
    one,
    { ...one, TASK_ID: '32' },
    { ...one, SIZE: -1 },
    { ...one, RESOURCE_ID: '***' },
    { ...one, EXTENSION: 'svg' },
  ]
  const attachments = attachmentsOf({ itemAttachments: { one: files } }, '31')
  const found = gallerySource(board, { id: '31', number: 101, images, attachments })
  assert.equal(found.target.itemId, '31')
  assert.equal(found.pictures.length, 2)
  assert.deepEqual(
    found.pictures.map((p) => p.id),
    [hash('first'), hash('second')],
  )
  assert.equal(found.pictures[1]?.size, 123)
  assert.doesNotMatch(
    JSON.stringify({ found, attachments }),
    /download-accl|event-id|first_detail|second/,
  )
  rememberDescription([], null)
  assert.deepEqual(
    gallerySource(board, { id: '31', number: 101, images: [], attachments: [] }).pictures,
    [],
  )
})

test('a local image key belongs to one reading of one product and item', async () => {
  const events: string[] = []
  const gallery = new Gallery('test', 'alpha', {
    loginMedia: async (_, id) => {
      events.push('login ' + id)
    },
    readMedia: async (_, id, { target }) => {
      events.push('read ' + id + target.itemNo)
      return [{ id: hash('second'), mime: 'image/jpeg', body: Buffer.from('photo') }]
    },
    forgetMedia: async (_, id) => {
      events.push('forget ' + id)
    },
  })
  await gallery.load(source, true)
  const rows = gallery.rows(source)
  assert.equal(rows.length, 1)
  const row = rows[0]
  assert.ok(row)
  assert.equal(row.label, 'Second')
  assert.equal(gallery.get(source, row.key)?.body.toString(), 'photo')
  const other = { ...source, target: { ...source.target, itemNo: '13' } }
  assert.deepEqual(gallery.rows(other), [])
  assert.equal(gallery.get(other, row.key), undefined)
  const twin = { ...source, target: { ...source.target, itemId: '32' } }
  assert.deepEqual(gallery.rows(twin), [])
  assert.equal(gallery.get(twin, row.key), undefined)
  assert.equal(gallery.get({ ...source, pictures: [] }, row.key), undefined)
  await gallery.load(source, false)
  assert.equal(gallery.get(source, row.key), undefined)
  await gallery.forget()
  assert.deepEqual(gallery.rows(source), [])
  assert.deepEqual(events, ['login alpha', 'read alpha101', 'read alpha101', 'forget alpha'])
})

test('forgetting cancels the read, rejects races and discards late images', async () => {
  const ready = Promise.withResolvers<void>()
  const gallery = new Gallery('test', 'alpha', {
    ...emptyDriver,
    readMedia: async (_, __, ___, signal) => {
      ready.resolve()
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      )
      return []
    },
  })
  const reading = assert.rejects(gallery.load(source, false), { name: 'AbortError' })
  await ready.promise
  await assert.rejects(gallery.load(source, false), /busy/)
  const closing = gallery.forget()
  await assert.rejects(gallery.forget(), /busy/)
  await Promise.all([closing, reading])
  assert.deepEqual(gallery.rows(source), [])
})
