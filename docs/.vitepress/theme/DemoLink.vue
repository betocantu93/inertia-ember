<script setup lang="ts">
import { DEMO_URL } from '../demo';

// A link to a page of the live demo: <DemoLink path="/ideas">the Ideas page</DemoLink>
const props = withDefaults(defineProps<{ path?: string }>(), { path: '/' });
</script>

<template>
  <a :href="DEMO_URL + props.path" target="_blank" rel="noreferrer" class="demo-link">
    <slot>Open it in the live demo</slot> ↗
  </a>
</template>
