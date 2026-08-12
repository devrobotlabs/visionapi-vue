/**
 * Official Vue composables for the Vision API — credit-based OCR and visual intelligence.
 *
 * The composables talk to **your** endpoint, which holds the API key and calls the Vision
 * API server-side. There is no publishable key and no test mode, so a key in a browser
 * bundle is a spending credential anyone can read; the README shows the four-line proxy
 * these composables expect.
 *
 * https://visionapi.io · docs: https://docs.visionapi.io
 */

export { createVisionAPI, useVisionOptions, visionKey } from './plugin.js';

export { useAnalyze, useAsk, useDetect, useTask, usePresets } from './composables.js';
export type {
  AnalyzeParams,
  MutationState,
  UseAnalyzeReturn,
  UseAskReturn,
  UseDetectReturn,
  UseTaskOptions,
  UseTaskReturn,
  UsePresetsReturn,
} from './composables.js';

export {
  VisionError,
  CancelledError,
  unwrap,
  value,
  rows,
  atLeast,
  belowConfidence,
  isField,
  isRows,
  buildFormData,
} from './core.js';

export type {
  AnalyzeResponse,
  Answer,
  ApiErrorBody,
  AskResponse,
  Confidence,
  Detection,
  DetectionCandidate,
  DetectResponse,
  ExtractionResult,
  Field,
  Modality,
  PresetSummary,
  RequestConfig,
  ResultValue,
  Row,
  Task,
  TaskStatus,
  VisionClientOptions,
} from './core.js';
