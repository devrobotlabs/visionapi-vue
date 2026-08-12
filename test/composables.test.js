/**
 * Offline tests. No API key, no network — `fetch` is stubbed and the composables run inside
 * a real component so scope disposal behaves as it does in an app.
 *
 *   npm test
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp, effectScope, nextTick, ref } from 'vue';

import {
  VisionError,
  belowConfidence,
  createVisionAPI,
  rows,
  unwrap,
  useAnalyze,
  useAsk,
  useDetect,
  usePresets,
  useTask,
  value,
} from '../dist/index.js';

/** A `fetch` that replays canned responses and records what it was called with. */
function stubFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const next = queue.shift() ?? { status: 200, body: {} };
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImpl, calls };
}

/**
 * Runs `setup` inside a real effect scope and a real app injection context.
 *
 * `effectScope` is what makes `onScopeDispose` — and therefore cancel-on-unmount — behave
 * as it does in a component, and `app.runWithContext` gives `inject` the plugin's values
 * without needing a DOM to mount into.
 */
function mount(setup, pluginOptions) {
  const app = createApp({ render: () => null });
  if (pluginOptions) app.use(createVisionAPI(pluginOptions));

  const scope = effectScope();
  let result;
  scope.run(() => {
    result = app.runWithContext(setup);
  });

  return { result, unmount: () => scope.stop() };
}

const FILE = new Blob(['fake bytes'], { type: 'image/png' });

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('useAnalyze posts multipart to your endpoint and exposes the result', async () => {
  const { fetchImpl, calls } = stubFetch([
    {
      status: 200,
      body: {
        id: 'req_1',
        status: 'completed',
        credits_used: 1,
        credits_remaining: 10,
        pages: 1,
        result: { total: { value: 12.5, confidence: 'high' } },
      },
    },
  ]);

  const app = mount(() => useAnalyze(), {
    baseUrl: '/api/vision',
    fetch: fetchImpl,
    headers: { authorization: 'Bearer session-token' },
  });

  assert.equal(app.result.isLoading.value, false);
  assert.equal(app.result.data.value, null);

  await app.result.analyze(FILE, { preset: 'receipt', min_confidence: 'mid' });
  await nextTick();

  assert.equal(app.result.data.value.result.total.value, 12.5);
  assert.equal(app.result.isLoading.value, false);
  assert.equal(app.result.error.value, null);

  const call = calls[0];
  assert.equal(call.url, '/api/vision/analyze', 'requests go to your server, never to the API directly');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.authorization, 'Bearer session-token');
  assert.equal(call.init.body.get('preset'), 'receipt');
  assert.equal(call.init.body.get('min_confidence'), 'mid');
  assert.ok(call.init.body.get('file'));

  app.unmount();
});

test('a failure lands on error with the API code intact', async () => {
  const { fetchImpl } = stubFetch([
    {
      status: 402,
      body: {
        error: {
          code: 'insufficient_credits',
          message: 'This request requires 3 credits but only 1 are available.',
          details: { required: 3, available: 1 },
        },
      },
    },
  ]);

  const app = mount(() => useAnalyze(), { fetch: fetchImpl });

  await app.result.analyze(FILE, { preset: 'receipt' }).catch(() => {});
  await nextTick();

  const error = app.result.error.value;
  assert.ok(error instanceof VisionError);
  assert.equal(error.code, 'insufficient_credits');
  assert.equal(error.isInsufficientCredits, true);
  assert.equal(error.details.required, 3);
  assert.equal(error.userMessage, 'Out of credits.');

  app.unmount();
});

test('a proxy that swallows the envelope still produces a structured error', async () => {
  const { fetchImpl } = stubFetch([{ status: 500, body: { oops: true } }]);
  const app = mount(() => useAnalyze(), { fetch: fetchImpl });

  await app.result.analyze(FILE).catch(() => {});
  assert.equal(app.result.error.value.code, 'http_500');

  app.unmount();
});

test('reset clears the last result', async () => {
  const { fetchImpl } = stubFetch([{ status: 200, body: { id: 'req_2' } }]);
  const app = mount(() => useAnalyze(), { fetch: fetchImpl });

  await app.result.analyze(FILE);
  assert.equal(app.result.data.value.id, 'req_2');

  app.result.reset();
  assert.equal(app.result.data.value, null);

  app.unmount();
});

test('useAsk rejects more than five questions without sending anything', async () => {
  const { fetchImpl, calls } = stubFetch([]);
  const app = mount(() => useAsk(), { fetch: fetchImpl });

  await app.result.ask(FILE, ['1', '2', '3', '4', '5', '6']).catch(() => {});

  assert.equal(app.result.error.value.code, 'too_many_questions');
  assert.equal(calls.length, 0, 'nothing reached the network, so nothing could be charged');

  app.unmount();
});

test('useDetect posts to /detect', async () => {
  const { fetchImpl, calls } = stubFetch([
    { status: 200, body: { id: 'req_3', recommended: 'receipt', fallback: false, credits_used: 0, detections: [] } },
  ]);
  const app = mount(() => useDetect(), { fetch: fetchImpl });

  await app.result.detect(FILE);

  assert.equal(app.result.data.value.recommended, 'receipt');
  assert.equal(calls[0].url, '/api/vision/detect');

  app.unmount();
});

test('useTask starts polling when a reactive id appears, and stops when it settles', async () => {
  const { fetchImpl, calls } = stubFetch([
    { status: 200, body: { task_id: 'task_1', status: 'processing' } },
    {
      status: 200,
      body: {
        task_id: 'task_1',
        status: 'completed',
        credits_used: 3,
        result: { total: { value: 9, confidence: 'high' } },
      },
    },
  ]);

  let settled = null;
  const taskId = ref(null);
  const app = mount(
    () => useTask(taskId, { pollInterval: 1, fetch: fetchImpl, onSettled: (task) => (settled = task) }),
    { fetch: fetchImpl },
  );

  await wait(20);
  assert.equal(calls.length, 0, 'a null id polls nothing');

  taskId.value = 'task_1';
  await nextTick();
  await wait(60);

  assert.equal(app.result.task.value.status, 'completed');
  assert.equal(app.result.isDone.value, true);
  assert.equal(app.result.isPolling.value, false);
  assert.equal(settled?.task_id, 'task_1');
  assert.equal(calls.length, 2, 'polling stops as soon as the task settles');
  assert.equal(calls[0].url, '/api/vision/tasks/task_1');

  app.unmount();
});

test('usePresets loads the catalog', async () => {
  const { fetchImpl, calls } = stubFetch([
    { status: 200, body: { data: [{ name: 'invoice', field_count: 37 }, { name: 'receipt', field_count: 14 }] } },
  ]);

  const app = mount(() => usePresets(), { fetch: fetchImpl });
  await wait(10);

  assert.equal(app.result.presets.value.length, 2);
  assert.equal(app.result.isLoading.value, false);
  assert.equal(calls[0].url, '/api/vision/presets');

  app.unmount();
});

test('helpers understand leaves, rows and absent values', () => {
  const result = {
    invoice_id: { value: 'A-1', confidence: 'high' },
    carrier: { value: null, confidence: 'low' },
    total: { value: 10, confidence: 'mid' },
    line_item: [
      {
        description: { value: 'Widget', confidence: 'high' },
        amount: { value: 25, confidence: 'high' },
      },
    ],
  };

  assert.deepEqual(unwrap(result, { dropNull: true }), {
    invoice_id: 'A-1',
    total: 10,
    line_item: [{ description: 'Widget', amount: 25 }],
  });
  assert.equal(value(result, 'invoice_id'), 'A-1');
  assert.equal(value(result, 'carrier', 'fallback'), 'fallback');
  assert.equal(rows(result, 'line_item').length, 1);
  assert.deepEqual(belowConfidence(result, 'high'), ['total']);
});
