import type { Page } from '@inertiajs/core';
import { createInertiaApp, type PageRenderer } from 'inertia-ember';
import { fastSsr } from 'inertia-ember/experimental/server';
import { renderToString } from 'inertia-ember/server';

const pages = import.meta.glob('./pages/*.gts', { eager: true });

const renderPromise = createInertiaApp({
  resolve: (name) => pages[`./pages/${name}.gts`] as never,
  experimental: { ssr: fastSsr() },
}) as Promise<PageRenderer>;

export default async (page: Page) => (await renderPromise)(page, renderToString);
