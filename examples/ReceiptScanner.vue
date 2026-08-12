<!--
  Upload → extract → editable form.

  The pattern worth copying: extract at the default `min_confidence: 'low'` so nothing is
  silently dropped, prefill a form from `unwrap()`, and mark the fields that came back
  weakly so a person looks at those and only those.
-->

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { belowConfidence, unwrap, useAnalyze } from '@devrobotlabs/visionapi-vue';

const emit = defineEmits<{ save: [receipt: Record<string, unknown>] }>();

const { analyze, data, isLoading, error, progress, reset } = useAnalyze();
const form = ref<Record<string, unknown>>({});

// A preset response carries every field of the preset; dropNull leaves only what the
// document actually had, which is the right starting point for a form.
watch(data, (result) => {
  if (result) form.value = unwrap(result.result, { dropNull: true });
});

const weak = computed(() => new Set(belowConfidence(data.value?.result, 'high')));

const scalarFields = computed(() =>
  Object.entries(form.value).filter(([, value]) => !Array.isArray(value)),
);

const lineItems = computed(() =>
  Array.isArray(form.value.line_item) ? (form.value.line_item as Record<string, unknown>[]) : [],
);

function onPick(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  // The promise rejects on failure too; `error` is set either way, so ignoring the
  // rejection here is deliberate rather than sloppy.
  if (file) analyze(file, { preset: 'receipt' }).catch(() => {});
}
</script>

<template>
  <section>
    <label>
      Receipt
      <input type="file" accept="image/*,application/pdf" :disabled="isLoading" @change="onPick" />
    </label>

    <p v-if="isLoading">
      <progress :value="progress" max="1" /> {{ Math.round(progress * 100) }}%
    </p>

    <p v-if="error" role="alert">
      {{ error.userMessage }}
      <!-- Retrying an out-of-credits error cannot succeed, so do not offer it. -->
      <button v-if="!error.isInsufficientCredits" @click="reset">Try again</button>
    </p>

    <form v-if="data" @submit.prevent="emit('save', form)">
      <p>
        {{ data.credits_used }} credit(s) · {{ data.pages }} page(s)
        <span v-if="weak.size"> · {{ weak.size }} field(s) worth checking</span>
      </p>

      <label v-for="[field, value] in scalarFields" :key="field">
        {{ field.replace(/_/g, ' ') }}
        <input
          :value="value ?? ''"
          :aria-invalid="weak.has(field)"
          @input="form[field] = ($event.target as HTMLInputElement).value"
        />
        <small v-if="weak.has(field)">Low confidence — please check</small>
      </label>

      <!-- A line-item array is a bare array whose cells are wrapped individually, so a row
           from unwrap() is already a plain object. -->
      <table v-if="lineItems.length">
        <tbody>
          <tr v-for="(line, index) in lineItems" :key="index">
            <td>{{ line.description }}</td>
            <td>{{ line.quantity }}</td>
            <td>{{ line.amount }}</td>
          </tr>
        </tbody>
      </table>

      <button type="submit">Save</button>
    </form>
  </section>
</template>
