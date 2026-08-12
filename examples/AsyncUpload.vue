<!--
  A long PDF through the queue.

  A synchronous request is killed at 60 seconds, which a 50-page contract will blow past.
  The submission returns a task id immediately, and `useTask` polls until it settles — so
  the page stays responsive and the user can watch it progress.
-->

<script setup lang="ts">
import { ref } from 'vue';
import { unwrap, useTask } from '@devrobotlabs/visionapi-vue';

const taskId = ref<string | null>(null);
const submitting = ref(false);

const { task, isPolling, isDone, error, stop } = useTask(taskId, {
  pollInterval: 2000,
  maxWait: 15 * 60_000,
});

async function onPick(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;

  submitting.value = true;
  try {
    const form = new FormData();
    form.set('file', file);
    form.set('preset', 'contract');
    form.set('pages', '1-50');

    // Your endpoint calls analyzeAsync() and returns the { task_id } it gets back.
    const response = await fetch('/api/vision/analyze-async', { method: 'POST', body: form });
    const body = await response.json();
    taskId.value = body.task_id;   // polling starts here
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section>
    <input type="file" accept="application/pdf" :disabled="submitting" @change="onPick" />

    <p v-if="isPolling">
      {{ task?.status === 'processing' ? 'Extracting…' : 'Queued…' }}
      <button @click="stop">Stop watching</button>
    </p>

    <p v-if="error" role="alert">{{ error.userMessage }}</p>

    <!-- A failed task costs 0 credits — the reservation is released in full. -->
    <p v-if="isDone && task?.status === 'failed'" role="alert">
      Extraction failed ({{ task.error?.code }}). You were not charged.
    </p>

    <template v-if="isDone && task?.status === 'completed'">
      <p>{{ task.credits_used }} credits · {{ task.pages }} pages</p>
      <pre>{{ unwrap(task.result, { dropNull: true }) }}</pre>
    </template>
  </section>
</template>
