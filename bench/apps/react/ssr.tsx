import { createInertiaApp } from '@inertiajs/react';
import type { Page } from '@inertiajs/core';
import { renderToString } from 'react-dom/server';

const pages = import.meta.glob('./pages/*.tsx', { eager: true });

const renderPromise = createInertiaApp({ resolve: (name) => pages[`./pages/${name}.tsx`] as never });

export default async (page: Page) => (await renderPromise)!(page as never, renderToString);
