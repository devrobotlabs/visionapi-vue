import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type { ComputedRef, MaybeRefOrGetter, Ref } from 'vue';
import { toValue } from 'vue';
import { useVisionOptions } from './plugin.js';
import { buildFormData, CancelledError, request, upload, VisionError } from './core.js';
import type {
  AnalyzeResponse,
  AskResponse,
  Confidence,
  DetectResponse,
  PresetSummary,
  RequestConfig,
  Task,
  VisionClientOptions,
} from './core.js';

/** What every mutation composable returns. */
export interface MutationState<T> {
  /** The last successful response, or `null` before the first one. */
  data: Ref<T | null>;
  /** `true` while a request is in flight. */
  isLoading: Ref<boolean>;
  /** The last failure, cleared when a new request starts. */
  error: Ref<VisionError | null>;
  /** Upload progress, 0–1. */
  progress: Ref<number>;
  /** Aborts the request in flight. Safe to call when there is none. */
  cancel: () => void;
  /** Clears `data`, `error` and `progress` — for a "scan another" button. */
  reset: () => void;
}

/**
 * The shared machinery: one request at a time, cancellable, and cancelled automatically
 * when the component's scope is disposed — which is what turns "works in dev" into "works
 * when someone navigates away mid-upload".
 */
function useMutation<T>() {
  const data = shallowRef<T | null>(null);
  const isLoading = ref(false);
  const error = shallowRef<VisionError | null>(null);
  const progress = ref(0);

  let controller: AbortController | null = null;

  const cancel = () => {
    controller?.abort();
    controller = null;
    isLoading.value = false;
  };

  const reset = () => {
    data.value = null;
    error.value = null;
    progress.value = 0;
  };

  // Only inside a component; calling a composable outside one is legal and should not warn.
  if (getCurrentScope()) onScopeDispose(cancel);

  const run = async (send: (config: RequestConfig) => Promise<T>): Promise<T> => {
    controller?.abort();
    const next = new AbortController();
    controller = next;

    isLoading.value = true;
    error.value = null;
    progress.value = 0;

    try {
      const result = await send({
        signal: next.signal,
        onProgress: (fraction) => {
          progress.value = fraction;
        },
      });
      if (!next.signal.aborted) {
        data.value = result;
        isLoading.value = false;
      }
      return result;
    } catch (err) {
      isLoading.value = false;
      if (!(err instanceof CancelledError) && !next.signal.aborted) {
        error.value =
          err instanceof VisionError
            ? err
            : new VisionError(0, { code: 'network_error', message: String(err) });
      }
      throw err;
    }
  };

  return { data, isLoading, error, progress, cancel, reset, run };
}

/** Parameters an extraction accepts. They are forwarded to your endpoint verbatim. */
export interface AnalyzeParams {
  /** A catalog name, or `'auto'` to let the API classify the file first (free). */
  preset?: string;
  /** Custom fields, alone or on top of a preset. */
  schema?: Record<string, unknown>;
  /** A schema saved in your dashboard. Mutually exclusive with `preset` and `schema`. */
  schema_name?: string;
  /** PDF page selection, e.g. `'1-3,7'`. You are charged for selected pages only. */
  pages?: string;
  language_hint?: string;
  /** `'high'` renders pages at higher resolution. Same credit cost, slower. */
  detail?: 'standard' | 'high';
  output?: 'json' | 'text';
  include_raw_text?: boolean;
  /** Fields below this level come back `null`, with confidence preserved. */
  min_confidence?: Confidence;
}

export interface UseAnalyzeReturn extends MutationState<AnalyzeResponse> {
  /** Uploads the file and resolves with the extraction. Rejects on failure. */
  analyze: (file: File | Blob, params?: AnalyzeParams) => Promise<AnalyzeResponse>;
}

/**
 * Extract structured data from one file the user picked.
 *
 * ```vue
 * <script setup lang="ts">
 * import { useAnalyze, unwrap } from '@devrobotlabs/visionapi-vue';
 *
 * const { analyze, data, isLoading, error, progress } = useAnalyze();
 *
 * function onPick(event: Event) {
 *   const file = (event.target as HTMLInputElement).files?.[0];
 *   if (file) analyze(file, { preset: 'receipt' }).catch(() => {});
 * }
 * </script>
 *
 * <template>
 *   <input type="file" @change="onPick" />
 *   <progress v-if="isLoading" :value="progress" max="1" />
 *   <p v-if="error" role="alert">{{ error.userMessage }}</p>
 *   <pre v-if="data">{{ unwrap(data.result, { dropNull: true }) }}</pre>
 * </template>
 * ```
 *
 * The request goes to `POST {baseUrl}/analyze` on your own server, which holds the API key.
 */
export function useAnalyze(options?: VisionClientOptions): UseAnalyzeReturn {
  const resolved = useVisionOptions(options);
  const { run, ...state } = useMutation<AnalyzeResponse>();

  return {
    ...state,
    analyze: (file, params = {}) =>
      run((config) => upload<AnalyzeResponse>(resolved, '/analyze', buildFormData(file, params), config)),
  };
}

export interface UseAskReturn extends MutationState<AskResponse> {
  ask: (
    file: File | Blob,
    questions: string[],
    params?: Omit<AnalyzeParams, 'preset' | 'schema' | 'schema_name'>,
  ) => Promise<AskResponse>;
}

/**
 * Ask up to 5 questions about one file, priced exactly like an extraction.
 *
 * Branch on `answer.verdict` (`'yes' | 'no' | 'uncertain' | 'n/a'`) rather than parsing the
 * prose — `'uncertain'` is a real answer meaning the image does not settle the question.
 */
export function useAsk(options?: VisionClientOptions): UseAskReturn {
  const resolved = useVisionOptions(options);
  const { run, ...state } = useMutation<AskResponse>();

  return {
    ...state,
    ask: (file, questions, params = {}) =>
      // The check runs inside `run` so a bad call lands on `error` like any other failure,
      // rather than rejecting past the composable's state.
      run((config) => {
        if (questions.length === 0 || questions.length > 5) {
          throw new VisionError(0, {
            code: 'too_many_questions',
            message: `Provide 1 to 5 questions — received ${questions.length}.`,
          });
        }
        return upload<AskResponse>(resolved, '/ask', buildFormData(file, { ...params, questions }), config);
      }),
  };
}

export interface UseDetectReturn extends MutationState<DetectResponse> {
  detect: (file: File | Blob, params?: { detail?: 'standard' | 'high' }) => Promise<DetectResponse>;
}

/**
 * Ask what a file is before committing to an extraction.
 *
 * Metered at 1 credit per 5 calls whatever the page count, so it is cheap enough to run on
 * every upload — useful for showing "this looks like a receipt" and letting the user confirm
 * before you spend real credits. `recommended` is exactly what `preset: 'auto'` would run.
 */
export function useDetect(options?: VisionClientOptions): UseDetectReturn {
  const resolved = useVisionOptions(options);
  const { run, ...state } = useMutation<DetectResponse>();

  return {
    ...state,
    detect: (file, params = {}) =>
      run((config) => upload<DetectResponse>(resolved, '/detect', buildFormData(file, params), config)),
  };
}

export interface UseTaskOptions extends VisionClientOptions {
  /** Milliseconds between polls. Default 2 000, which is what the docs recommend. */
  pollInterval?: number;
  /** Stop polling after this long. Default 600 000 (10 minutes). */
  maxWait?: number;
  /** Called once when the task reaches `completed` or `failed`. */
  onSettled?: (task: Task) => void;
}

export interface UseTaskReturn {
  task: Ref<Task | null>;
  isPolling: Ref<boolean>;
  error: Ref<VisionError | null>;
  /** `true` once the task reaches `completed` or `failed`. */
  isDone: ComputedRef<boolean>;
  /** Stop polling now. The task itself keeps running server-side. */
  stop: () => void;
}

/**
 * Poll an async task until it settles.
 *
 * `taskId` is reactive: pass a ref that starts as `null`, and polling begins the moment your
 * submission fills it in.
 *
 * ```ts
 * const taskId = ref<string | null>(null);
 * const { task, isDone } = useTask(taskId);
 * ```
 *
 * Polling stops on its own when the task finishes, when `maxWait` elapses, and when the
 * component unmounts. A transient failure mid-poll does not throw the result away; only a
 * terminal one (404, 410, 401, 403) stops it and lands on `error`.
 */
export function useTask(
  taskId: MaybeRefOrGetter<string | null | undefined>,
  options: UseTaskOptions = {},
): UseTaskReturn {
  const resolved = useVisionOptions(options);
  const { pollInterval = 2000, maxWait = 600_000, onSettled } = options;

  const task = shallowRef<Task | null>(null);
  const error = shallowRef<VisionError | null>(null);
  const isPolling = ref(false);

  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const stop = () => {
    stopped = true;
    isPolling.value = false;
    controller?.abort();
    if (timer) clearTimeout(timer);
  };

  watch(
    () => toValue(taskId),
    (id) => {
      controller?.abort();
      if (timer) clearTimeout(timer);

      if (!id) {
        task.value = null;
        error.value = null;
        isPolling.value = false;
        return;
      }

      stopped = false;
      isPolling.value = true;
      error.value = null;

      const next = new AbortController();
      controller = next;
      const deadline = Date.now() + maxWait;
      let settled = false;

      const poll = async () => {
        if (stopped || next.signal.aborted) return;

        try {
          const result = await request<Task>(resolved, `/tasks/${encodeURIComponent(id)}`, {
            signal: next.signal,
          });
          if (stopped || next.signal.aborted) return;

          task.value = result;

          if (result.status === 'completed' || result.status === 'failed') {
            isPolling.value = false;
            if (!settled) {
              settled = true;
              onSettled?.(result);
            }
            return;
          }
        } catch (err) {
          if (next.signal.aborted) return;
          // A transient failure while polling should not throw the result away; only a
          // terminal one is worth surfacing and stopping for.
          const visionError = err instanceof VisionError ? err : null;
          if (visionError && [404, 410, 401, 403].includes(visionError.status)) {
            error.value = visionError;
            isPolling.value = false;
            return;
          }
        }

        if (Date.now() >= deadline) {
          isPolling.value = false;
          return;
        }
        timer = setTimeout(poll, pollInterval);
      };

      void poll();
    },
    { immediate: true },
  );

  if (getCurrentScope()) onScopeDispose(stop);

  return {
    task,
    isPolling,
    error,
    isDone: computed(() => task.value?.status === 'completed' || task.value?.status === 'failed'),
    stop,
  };
}

export interface UsePresetsReturn {
  presets: Ref<PresetSummary[]>;
  isLoading: Ref<boolean>;
  error: Ref<VisionError | null>;
  reload: () => Promise<void>;
}

/**
 * The preset catalog, for a picker.
 *
 * Fetching it beats hardcoding a list: presets are versioned, new ones appear, and the
 * catalog carries the descriptions you want next to each option.
 */
export function usePresets(options?: VisionClientOptions): UsePresetsReturn {
  const resolved = useVisionOptions(options);
  const presets = shallowRef<PresetSummary[]>([]);
  const isLoading = ref(true);
  const error = shallowRef<VisionError | null>(null);

  let controller: AbortController | null = null;

  const reload = async () => {
    controller?.abort();
    const next = new AbortController();
    controller = next;

    isLoading.value = true;
    error.value = null;

    try {
      const body = await request<{ data: PresetSummary[] }>(resolved, '/presets', { signal: next.signal });
      if (next.signal.aborted) return;
      presets.value = body.data ?? [];
    } catch (err) {
      if (next.signal.aborted) return;
      error.value =
        err instanceof VisionError
          ? err
          : new VisionError(0, { code: 'network_error', message: String(err) });
    } finally {
      if (!next.signal.aborted) isLoading.value = false;
    }
  };

  void reload();
  if (getCurrentScope()) onScopeDispose(() => controller?.abort());

  return { presets, isLoading, error, reload };
}
