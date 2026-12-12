import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findText, parseResult } from '../src/lib/transcribe'

test('finds the answer text wherever the Interactions API puts it', () => {
  assert.equal(findText({ output_text: '{"a":1}' }), '{"a":1}')
  assert.equal(findText({ outputs: [{ type: 'thought', summary: [] }, { type: 'text', text: '{"transcript":' }, { type: 'text', text: '"hi","summary":"s"}' }] }), '{"transcript":"hi","summary":"s"}')
  assert.equal(findText({ outputs: [{ content: [{ type: 'text', text: 'x' }] }] }), 'x')
})

test('reads the transcript and summary, fenced or not', () => {
  assert.deepEqual(parseResult('{"transcript":" Hello there. ","summary":"- Greeting"}'), { transcript: 'Hello there.', summary: '- Greeting' })
  assert.deepEqual(parseResult('```json\n{"transcript":"a","summary":"b"}\n```'), { transcript: 'a', summary: 'b' })
  assert.deepEqual(parseResult('Just words'), { transcript: 'Just words', summary: '' })
})
