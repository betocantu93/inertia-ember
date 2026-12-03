import type { Page } from '@inertiajs/core';
import { createInertiaApp } from '@inertiajs/vue3';
import { renderToString } from 'vue/server-renderer';

const pages = import.meta.glob('./pages/*.vue', { eager: true });

const renderPromise = createInertiaApp({ resolve: (name) => pages[`./pages/${name}.vue`] as never });

export default async (page: Page) => (await renderPromise)!(page as never, renderToString as never);
