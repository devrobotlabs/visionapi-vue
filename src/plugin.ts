import { inject, type App, type InjectionKey } from 'vue';
import type { VisionClientOptions } from './core.js';

/** The injection key the plugin provides and the composables read. */
export const visionKey: InjectionKey<VisionClientOptions> = Symbol('visionapi');

/**
 * A Vue plugin that gives every composable below it your endpoint's base path and headers.
 *
 * ```ts
 * import { createVisionAPI } from '@devrobotlabs/visionapi-vue';
 *
 * app.use(createVisionAPI({
 *   baseUrl: '/api/vision',
 *   headers: () => ({ authorization: `Bearer ${session.token}` }),
 * }));
 * ```
 *
 * `baseUrl` points at **your** server, not at `api.visionapi.io` — an API key is a live
 * spending credential and must never reach a browser. Pass `headers` as a function when the
 * value changes (a rotating session token); it is read at request time, not at install time.
 *
 * The plugin is optional: every composable takes the same options directly, which is handy
 * for a one-off or a Storybook story.
 */
export function createVisionAPI(options: VisionClientOptions = {}) {
  return {
    install(app: App) {
      app.provide(visionKey, options);
    },
  };
}

/**
 * The options a composable should use: what was passed in, falling back to the plugin,
 * falling back to the defaults.
 */
export function useVisionOptions(overrides?: VisionClientOptions): VisionClientOptions {
  const provided = inject(visionKey, null);
  return { ...(provided ?? {}), ...(overrides ?? {}) };
}
