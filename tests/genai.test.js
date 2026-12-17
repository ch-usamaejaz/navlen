import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Type, ThinkingLevel } from '@google/genai';
import { generateJson, embedOne, setClientForTests } from '../src/genai.js';

// With a paid key prompts go out as they are. On the free plan your resume's names are swapped first (free-plan.test.js).
Object.assign(process.env, { GEMINI_API_KEY: 'paid-key', GEMINI_API_KEY_FREE_TIER: '' });

function fakeClient({ text = '{}', embeddings = [{ values: [0.1, 0.2] }] } = {}) {
  const calls = { generate: [], embed: [] };
  return {
    calls,
    models: {
      async generateContent(params) {
        calls.generate.push(params);
        return { text, usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } };
      },
      async embedContent(params) {
        calls.embed.push(params);
        return { embeddings };
      },
    },
  };
}

after(() => setClientForTests(null));

test('generateJson: JSON mode, with the schema and thinking level when given', async () => {
  const fake = fakeClient({ text: '{"ok":true}' });
  setClientForTests(fake);
  const schema = { type: Type.OBJECT, properties: { ok: { type: Type.BOOLEAN } } };
  const res = await generateJson('gemini-x', 'prompt text', { schema, thinkingLevel: ThinkingLevel.LOW });
  assert.equal(res.text, '{"ok":true}');
  assert.equal(res.usageMetadata.promptTokenCount, 10);
  assert.deepEqual(fake.calls.generate[0], {
    model: 'gemini-x',
    contents: 'prompt text',
    config: { responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'LOW' } },
  });
});

test('generateJson: no schema or thinking config unless asked', async () => {
  const fake = fakeClient();
  setClientForTests(fake);
  await generateJson('gemini-y', 'p');
  assert.deepEqual(fake.calls.generate[0].config, { responseMimeType: 'application/json' });
});

test('embedOne: returns the vector, and fails on an empty response', async () => {
  const fake = fakeClient({ embeddings: [{ values: [1, 2, 3] }] });
  setClientForTests(fake);
  assert.deepEqual(await embedOne('emb-model', 'text'), [1, 2, 3]);
  assert.deepEqual(fake.calls.embed[0], { model: 'emb-model', contents: 'text' });
  setClientForTests(fakeClient({ embeddings: [] }));
  await assert.rejects(() => embedOne('emb-model', 'text'), /empty embedding/);
});

test('the demo never reaches Gemini, even with a key set', async () => {
  const saved = { key: process.env.GEMINI_API_KEY, demo: process.env.NAVLEN_DEMO };
  setClientForTests(null);
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.NAVLEN_DEMO = '1';
  try {
    await assert.rejects(() => generateJson('gemini-x', 'p'), /off in the demo/);
    await assert.rejects(() => embedOne('emb-model', 'text'), /off in the demo/);
  } finally {
    for (const [name, value] of [['GEMINI_API_KEY', saved.key], ['NAVLEN_DEMO', saved.demo]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
