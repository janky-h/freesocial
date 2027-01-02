import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './support'
import { requestText } from '../src/features/providers'

test('a provider reasoning field alone cannot become a reply suggestion', async (t) => {
  const { app } = fixture(t)
  const previous = global.fetch
  t.after(() => {
    global.fetch = previous
  })
  let content = ''
  global.fetch = async () =>
    Response.json({ choices: [{ message: { content, reasoning_content: 'internal notes' } }] })
  const read = () => requestText(app.state, 'http://127.0.0.1:38129/v1/chat/completions', {}, {})
  await assert.rejects(read(), /connection/)
  content = 'Thanks for reading!'
  assert.equal(await read(), content)
})
