# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[semantic versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] — 2026-08-09

First public release.

- `useAnalyze`, `useAsk`, `useDetect` — one file in, structured JSON out, with upload
  progress, cancellation and automatic cleanup on scope disposal
- `useTask` — takes a reactive id and polls until the task settles, then stops
- `usePresets` — the catalog, for a picker
- `createVisionAPI()` plugin for the endpoint base path and headers, with per-composable
  overrides
- `VisionError` with `code`, the convenience flags, and a `userMessage` you can render
- `unwrap` / `value` / `rows` / `belowConfidence` result helpers
- Built for the backend-proxy pattern: the composables talk to your endpoint, never to the
  API directly, because an API key is a live spending credential
