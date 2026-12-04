<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { computed, onMounted, shallowRef } from 'vue';

import { markMounted } from '../../shared/mounted.ts';
import { type ListProps, reversed, totalVotes, voteAll, voteOne } from '../../shared/types.ts';

const props = defineProps<ListProps>();
// A shallow ref, replaced on each change, like React's useState and Ember's @tracked.
const items = shallowRef(props.items);
const total = computed(() => totalVotes(items.value));

onMounted(markMounted);
</script>

<template>
  <main>
    <h1>{{ title }}</h1>
    <p class="summary">{{ items.length }} items · {{ total }} votes</p>
    <div class="actions">
      <button id="vote-all" type="button" @click="items = voteAll(items)">Vote all</button>
      <button id="reverse" type="button" @click="items = reversed(items)">Reverse</button>
    </div>
    <ul>
      <li v-for="item in items" :key="item.id">
        <Link :href="`/items/${item.id}`">{{ item.title }}</Link>
        <span class="category">{{ item.category }}</span>
        <button class="vote" type="button" @click="items = voteOne(items, item.id)">{{ item.votes }}</button>
      </li>
    </ul>
  </main>
</template>
