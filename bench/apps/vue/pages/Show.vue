<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { onMounted } from 'vue';

import { markMounted } from '../../shared/mounted.ts';
import type { ShowProps } from '../../shared/types.ts';

defineProps<ShowProps>();

onMounted(markMounted);
</script>

<template>
  <main>
    <h1 id="show-title">{{ item.title }}</h1>
    <p>{{ item.category }} · {{ item.votes }} votes</p>
    <Link id="back" :href="back">Back</Link>
  </main>
</template>
