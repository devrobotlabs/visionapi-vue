<!--
  Confirm the document type before spending credits.

  `detect` costs 1 credit per 10 calls whatever the page count, because it only reads page
  1 — so it is cheap enough to run on every upload. Extraction costs 1 per page, which is
  why asking first is worth it for a 40-page PDF nobody has looked at.
-->

<script setup lang="ts">
import { ref } from 'vue';
import { unwrap, useAnalyze, useDetect } from '@devrobotlabs/visionapi-vue';
import type { DetectResponse } from '@devrobotlabs/visionapi-vue';

const file = ref<File | null>(null);
const guess = ref<DetectResponse | null>(null);

const { detect, isLoading: isDetecting } = useDetect();
const { analyze, data, isLoading: isAnalyzing, error } = useAnalyze();

async function onPick(event: Event) {
  const picked = (event.target as HTMLInputElement).files?.[0] ?? null;
  file.value = picked;
  guess.value = null;
  if (picked) guess.value = await detect(picked).catch(() => null);
}

function extract(preset: string) {
  if (file.value) analyze(file.value, { preset }).catch(() => {});
}
</script>

<template>
  <section>
    <input type="file" accept="image/*,application/pdf" @change="onPick" />

    <p v-if="isDetecting">Working out what this is…</p>

    <template v-if="guess">
      <!-- `fallback` means nothing matched confidently and the generic preset was
           substituted. That is "shape unknown", not a match — say so rather than pretending. -->
      <p v-if="guess.fallback">
        We could not tell what this is
        <template v-if="guess.detections[0]"> — closest guess: {{ guess.detections[0].preset }}</template>.
        <button @click="extract('document')">Extract as a generic document</button>
      </p>

      <p v-else>
        This looks like a <strong>{{ guess.recommended }}</strong>.
        <button :disabled="isAnalyzing" @click="extract(guess.recommended)">Extract it</button>

        <select v-if="guess.detections.length > 1" @change="extract(($event.target as HTMLSelectElement).value)">
          <option>…or pick another</option>
          <option v-for="candidate in guess.detections" :key="candidate.preset" :value="candidate.preset"
                  :title="candidate.reason">
            {{ candidate.preset }} ({{ candidate.confidence }})
          </option>
        </select>
      </p>
    </template>

    <p v-if="error" role="alert">{{ error.userMessage }}</p>
    <pre v-if="data">{{ unwrap(data.result, { dropNull: true }) }}</pre>
  </section>
</template>
