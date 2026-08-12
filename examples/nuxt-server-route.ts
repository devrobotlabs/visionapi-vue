/**
 * The server half: a Nuxt server route that holds the API key.
 *
 * Put this at `server/api/vision/[...action].ts` and the composables work with
 * `createVisionAPI({ baseUrl: '/api/vision' })`. It covers all five paths they call.
 *
 *   npm install @devrobotlabs/visionapi
 */

import { VisionAPI, VisionAPIError } from '@devrobotlabs/visionapi';
import type { H3Event } from 'h3';

// One client for the process. VISION_API_KEY is read at construction and never leaves the
// server; nothing here is bundled for the browser.
const vision = new VisionAPI();

/** Forwarding the envelope is what lets the composables branch on `error.code`. */
function rethrow(error: unknown): never {
  if (error instanceof VisionAPIError) {
    throw createError({
      statusCode: error.status,
      statusMessage: error.code,
      data: { error: { code: error.code, message: error.message, details: error.details } },
    });
  }
  throw error;
}

export default defineEventHandler(async (event) => {
  const segments = (getRouterParam(event, 'action') ?? '').split('/').filter(Boolean);
  const [resource, id] = segments;

  // The catalog is public and static enough to cache.
  if (event.method === 'GET' && resource === 'presets') {
    setResponseHeader(event, 'cache-control', 'public, max-age=3600');
    return { data: await vision.presets().catch(rethrow) };
  }

  // Your own authorization and quota live here — this endpoint is spending real credits on
  // the caller's behalf.
  const user = await requireUser(event);

  if (event.method === 'GET' && resource === 'tasks' && id) {
    // Check the task belongs to this user before handing back customer content.
    await assertOwnsTask(user, id);
    return await vision.getTask(id).catch(rethrow);
  }

  if (event.method !== 'POST') {
    throw createError({ statusCode: 405, statusMessage: 'Method not allowed' });
  }

  const form = await readMultipartFormData(event);
  const upload = form?.find((part) => part.name === 'file');
  if (!upload) {
    throw createError({
      statusCode: 400,
      data: { error: { code: 'invalid_request', message: 'No file.' } },
    });
  }

  const field = (name: string) => {
    const part = form?.find((entry) => entry.name === name);
    return part ? part.data.toString('utf8') : undefined;
  };

  const file = { data: upload.data, filename: upload.filename ?? 'upload' };

  try {
    switch (resource) {
      case 'analyze': {
        const res = await vision.analyze({
          file,
          preset: field('preset') ?? 'auto',
          pages: field('pages'),
          minConfidence: field('min_confidence') as 'low' | 'mid' | 'high' | undefined,
        });
        await recordUsage(user, res.credits_used);
        return res;
      }

      case 'analyze-async': {
        setResponseStatus(event, 202);
        return await vision.analyzeAsync({
          file,
          preset: field('preset') ?? 'auto',
          pages: field('pages'),
          // A stable key means a double-submit from a flaky connection replays rather than
          // charging twice.
          idempotencyKey: `${user.id}:${file.filename}:${upload.data.length}`,
        });
      }

      case 'ask': {
        const questions = (form ?? [])
          .filter((part) => part.name === 'questions')
          .map((part) => part.data.toString('utf8'));
        const res = await vision.ask({ file, questions });
        await recordUsage(user, res.credits_used);
        return res;
      }

      case 'detect': {
        const res = await vision.detect({ file });
        await recordUsage(user, res.credits_used);
        return res;
      }

      default:
        throw createError({ statusCode: 404, statusMessage: 'Unknown action' });
    }
  } catch (error) {
    rethrow(error);
  }
});

/* Your own functions — stubs so this file reads as a whole. */
declare function requireUser(event: H3Event): Promise<{ id: string }>;
declare function recordUsage(user: { id: string }, credits: number): Promise<void>;
declare function assertOwnsTask(user: { id: string }, taskId: string): Promise<void>;
