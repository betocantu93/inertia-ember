const playwright = require('playwright');

// Runs against a seeded demo: `cargo run -- migrate:fresh --seed`, then `pnpm dev` (server, Vite and Reverb).
// BROWSER=firefox or BROWSER=webkit runs it in another engine.
const BASE = process.env.APP_URL ?? 'http://127.0.0.1:8000';
const BROWSER = process.env.BROWSER ?? 'chromium';
// Responses the flow causes on purpose: validation (422) and the missing page (404).
const EXPECTED = /\b(422|404)\b|Unprocessable|Not Found/i;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

(async () => {
  const browser = await playwright[BROWSER].launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await context.route(/fonts\.bunny\.net/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }),
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror in "${current}": ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !EXPECTED.test(m.text()) && errors.push(`console: ${m.text()}`));

  // Requests still open. WebKit reports one that a full page load (page.goto) cuts off as a network error,
  // where other browsers report an abort, so the flow lets them finish before navigating that way.
  const inflight = new Set();
  page.on('request', (r) => inflight.add(r));
  page.on('requestfinished', (r) => inflight.delete(r));
  page.on('requestfailed', (r) => inflight.delete(r));
  page.on(
    'response',
    (r) =>
      process.env.DEBUG_404 &&
      r.status() === 404 &&
      console.log(
        '404',
        current,
        r.request().method(),
        r.url(),
        JSON.stringify(r.request().headers()['x-inertia-partial-data'] ?? ''),
      ),
  );
  const settle = async () => {
    for (let waited = 0; inflight.size > 0 && waited < 5000; waited += 50) {
      await page.waitForTimeout(50);
    }
  };

  let current = '';
  const step = async (name, fn) => {
    current = name;
    try {
      await fn();
    } catch (error) {
      check(name, false, error.message.split('\n')[0]);
    }
  };

  await step('server-side rendering', async () => {
    // Without JavaScript, all a visitor gets is what the server rendered.
    const plain = await browser.newContext({ javaScriptEnabled: false });
    await plain.route(/fonts\.bunny\.net/, (route) =>
      route.fulfill({ status: 200, contentType: 'text/css', body: '' }),
    );
    const html = await plain.newPage();
    await html.goto(BASE + '/ideas');
    check('SSR: the list is in the HTML', (await html.locator('[data-test-idea]').count()) === 12);
    check(
      'SSR: <InfiniteScroll @as="ul"> renders a list',
      (await html.locator('ul > li [data-test-idea]').count()) === 12,
    );
    check('SSR: <WhenMounted> renders its fallback', (await html.locator('[data-test-uptime]').count()) === 0);
    await html.goto(BASE + '/dashboard');
    check(
      'SSR: title and <Head> meta in the head',
      (await html.title()) === 'Live · Inertia Ember',
      await html.title(),
    );
    check(
      'SSR: <Head> meta',
      (await html.locator('meta[name="description"][data-inertia="description"]').count()) === 1,
    );
    await plain.close();
  });

  await step('hydration', async () => {
    // Hold on to nodes the server rendered before any script runs; hydration keeps them, a re-render wouldn't.
    await page.addInitScript(() => {
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') {
          window.__serverNodes = [...document.querySelectorAll('#app header, #app h1')];
        }
      });
    });
    await page.goto(BASE + '/ideas/3', { waitUntil: 'networkidle' });
    check(
      'the browser attaches to the server markup',
      await page.evaluate(() => window.__serverNodes.length === 2 && window.__serverNodes.every((n) => n.isConnected)),
    );
    check('<WhenMounted> swaps its fallback for the content', (await page.locator('[data-test-uptime]').count()) === 1);
  });

  await step('home', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.evaluate(() => (window.__noReload = true));
    check('home renders hero', await page.getByText('Ember pages,').isVisible());
    check('home title from server head', (await page.title()).length > 0, await page.title());
  });

  await step('navigate keeps layout', async () => {
    await page.waitForTimeout(1100);
    const before = await page.locator('[data-test-uptime]').textContent();
    await page.getByRole('navigation', { name: 'Main' }).getByText('Ideas').click();
    await page.waitForURL('**/ideas');
    await page.locator('[data-test-idea]').first().waitFor();
    await page.waitForTimeout(1100);
    const after = await page.locator('[data-test-uptime]').textContent();
    check('client-side visit (no full reload)', await page.evaluate(() => window.__noReload === true));
    check('layout clock kept counting', after > before, `${before} -> ${after}`);
  });

  await step('infinite scroll', async () => {
    // On a tall screen the end of the list is already in view, so a second page may have loaded.
    const first = await page.locator('[data-test-idea]').count();
    check('pages come in twelves', first > 0 && first % 12 === 0, String(first));
    await page.mouse.wheel(0, 20000);
    await page.waitForFunction((n) => document.querySelectorAll('[data-test-idea]').length > n, first, {
      timeout: 8000,
    });
    const second = await page.locator('[data-test-idea]').count();
    check('scrolling loads the next page', second === first + 12, `${first} -> ${second}`);
    check(
      'count text follows',
      (await page.locator('[data-test-count]').innerText()).includes(`${second} of 60`),
      await page.locator('[data-test-count]').innerText(),
    );
  });

  await step('category filter', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-test-category="dx"]').click();
    await page.waitForURL('**/ideas?category=dx');
    await page.waitForTimeout(500);
    const badges = await page.locator('[data-test-idea] span.rounded-full').allInnerTexts();
    check('only dx ideas shown', badges.length > 0 && badges.every((b) => b.trim() === 'dx'), `${badges.length} cards`);
    check('still no full reload', await page.evaluate(() => window.__noReload === true));
  });

  await step('search', async () => {
    const word = (await page.locator('[data-test-idea] h2').first().innerText()).split(/\s+/)[0].replace(/\W/g, '');
    await page.locator('[data-test-search]').fill(word);
    await page.waitForURL(new RegExp(`search=${word}`), { timeout: 5000 });
    await page.waitForTimeout(400);
    const n = await page.locator('[data-test-idea]').count();
    check('search narrows the list', n >= 1, `"${word}" -> ${n}`);
    check(
      'search input kept focus',
      await page.evaluate(() => document.activeElement?.hasAttribute('data-test-search')),
    );
  });

  await step('services from the owner', async () => {
    await page.goto(BASE + '/ideas/2', { waitUntil: 'networkidle' });
    await page.locator('[data-test-bookmark]').click();
    check('save toggles', (await page.locator('[data-test-bookmark]').innerText()).includes('Saved'));
    await page.getByText('← All ideas').click();
    await page.waitForURL('**/ideas');
    await page.locator('[data-test-saved-idea="2"]').waitFor({ timeout: 5000 });
    check('the same service instance shows it on another page', true);
  });

  await step('remember view', async () => {
    await page.goto(BASE + '/ideas', { waitUntil: 'networkidle' });
    await page.locator('[data-test-view="list"]').click();
    await page.locator('[data-test-idea]').first().click();
    await page.waitForURL(/\/ideas\/\d+$/);
    await page.goBack();
    await page.waitForURL('**/ideas');
    await page.waitForTimeout(300);
    check(
      'list view survives back button',
      (await page.locator('[data-test-view="list"]').getAttribute('aria-pressed')) === 'true',
    );
  });

  await step('show: deferred + when visible', async () => {
    await page.goto(BASE + '/ideas/1', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-test-title]').waitFor();
    check('similar shows a skeleton first', await page.locator('[data-test-similar-loading]').isVisible());
    await page.locator('[data-test-similar]').waitFor({ timeout: 5000 });
    check('similar ideas arrive', true);
    const firstVisit = await page.evaluate(async () => {
      // A production build has an asset version; without it the server answers 409 to force a reload.
      const { version } = JSON.parse(document.querySelector('script[data-page]').textContent);
      const response = await fetch('/ideas/1', {
        headers: {
          'X-Inertia': 'true',
          'X-Inertia-Version': version ?? '',
          Accept: 'text/html, application/xhtml+xml',
        },
      });
      return Object.keys((await response.json()).props);
    });
    check(
      'first response leaves comments out',
      !firstVisit.includes('comments') && !firstVisit.includes('similar'),
      firstVisit.join(','),
    );
    await page.locator('#comments-title').scrollIntoViewIfNeeded();
    await page.locator('[data-test-comments]').waitFor({ timeout: 5000 });
    check('comments load when visible', (await page.locator('[data-test-comments] li').count()) >= 1);
  });

  await step('vote', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const before = Number(await page.locator('[data-test-votes]').innerText());
    await page.locator('[data-test-vote]').click();
    await page.waitForFunction((n) => Number(document.querySelector('[data-test-votes]').innerText) === n + 1, before, {
      timeout: 5000,
    });
    check('vote adds one', true, `${before} -> ${before + 1}`);
  });

  await step('comment form', async () => {
    await page.locator('#comment-body').scrollIntoViewIfNeeded();
    const count = await page.locator('[data-test-comments] li').count();
    await page.getByRole('button', { name: 'Post comment' }).click();
    await page.locator('[data-test-error="author"]').waitFor({ timeout: 5000 });
    check('empty comment shows errors', await page.locator('[data-test-error="body"]').isVisible());
    await page.locator('#comment-author').fill('Ada');
    await page.locator('#comment-body').fill('Glimmer and Rust, what a pair.');
    await page.getByRole('button', { name: 'Post comment' }).click();
    await page.locator('[data-test-toast]').waitFor({ timeout: 5000 });
    await page.waitForFunction((n) => document.querySelectorAll('[data-test-comments] li').length === n + 1, count, {
      timeout: 5000,
    });
    check('comment appears and toast shows', true, await page.locator('[data-test-toast]').innerText());
    check(
      'body field reset, name kept',
      (await page.locator('#comment-body').inputValue()) === '' &&
        (await page.locator('#comment-author').inputValue()) === 'Ada',
    );
  });

  await step('precognition and useHttp', async () => {
    await page.goto(BASE + '/ideas/new', { waitUntil: 'networkidle' });
    const validated = [];
    const onResponse = (r) => r.request().headers()['precognition'] && validated.push(r.status());
    page.on('response', onResponse);
    await page.locator('#title').fill('ab');
    await page.locator('#category').focus();
    await page.locator('[data-test-error="title"]').waitFor({ timeout: 5000 });
    check('<Form> validates a field on change', (await page.locator('[data-test-error]').count()) === 1);
    await page.locator('#title').fill('quia dolores voluptatem idea');
    await page.locator('[data-test-similar-titles]').waitFor({ timeout: 5000 });
    check('useHttp finds similar titles', (await page.locator('[data-test-similar-titles] li').count()) >= 1);
    await page.locator('#category').focus();
    await page.locator('[data-test-valid="title"]').waitFor({ timeout: 5000 });
    check('a valid field gets its mark', (await page.locator('[data-test-error="title"]').count()) === 0);
    check(
      'precognition answered 422 then 204',
      validated.includes(422) && validated.includes(204),
      validated.join(','),
    );
    page.off('response', onResponse);
  });

  await step('create with <Form>', async () => {
    await page.goto(BASE + '/ideas/new', { waitUntil: 'networkidle' });
    await page.locator('[data-test-submit]').click();
    await page.locator('[data-test-error="title"]').waitFor({ timeout: 5000 });
    check('server errors on each field', (await page.locator('[data-test-error]').count()) === 3);
    await page.locator('#title').fill('Ship inertia-ember');
    check('form is dirty after typing', await page.locator('[data-test-dirty]').isVisible());
    await page.locator('#category').selectOption('dx');
    await page.locator('#body').fill('An Ember adapter for Inertia v3, with a Laravel Rust demo.');
    await page.locator('[data-test-submit]').click();
    await page.waitForURL(/\/ideas\/\d+$/);
    await page.locator('[data-test-toast]').waitFor();
    check(
      'redirects to the new idea with a toast',
      (await page.locator('[data-test-title]').innerText()) === 'Ship inertia-ember',
      await page.locator('[data-test-toast]').innerText(),
    );
  });

  await step('edit with useForm + bind', async () => {
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.waitForURL(/\/edit$/);
    check('starts clean', (await page.locator('[data-test-dirty]').innerText()) === 'No changes');
    await page.locator('#title').fill('Ship inertia-ember v0.1');
    check('typing marks it dirty', (await page.locator('[data-test-dirty]').innerText()) === 'Unsaved changes');
    await page.locator('#title').fill('x');
    await page.locator('#body').focus();
    await page.locator('[data-test-error="title"]').waitFor({ timeout: 5000 });
    check('precognition error before saving', page.url().endsWith('/edit'));
    await page.locator('[data-test-save]').click();
    await page.locator('[data-test-error="title"]').waitFor();
    check('validation error on update', true);
    await page.locator('#title').fill('Ship inertia-ember v0.1');
    await page.locator('[data-test-save]').click();
    await page.waitForURL(/\/ideas\/\d+$/);
    check('saved title shows', (await page.locator('[data-test-title]').innerText()) === 'Ship inertia-ember v0.1');
  });

  await step('delete', async () => {
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForURL('**/ideas');
    await page.locator('[data-test-toast]').waitFor();
    check('delete redirects with toast', (await page.locator('[data-test-toast]').innerText()).includes('deleted'));
  });

  await step('dashboard polling', async () => {
    await settle();
    await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' });
    const t1 = await page.locator('[data-test-stat="time"]').innerText();
    await page.waitForTimeout(2600);
    const t2 = await page.locator('[data-test-stat="time"]').innerText();
    check('poll refreshes server time', t1 !== t2, `${t1} -> ${t2}`);
    check('tab title from <Head>', (await page.title()).includes('votes · Live'), await page.title());
    const votes = Number(await page.locator('[data-test-stat="votes"]').innerText());
    await page.locator('[data-test-simulate]').click();
    await page.waitForFunction(
      (n) => Number(document.querySelector('[data-test-stat="votes"]').innerText) >= n + 10,
      votes,
      { timeout: 5000 },
    );
    check('simulate adds 10 votes', true);
    await page.locator('[data-test-toggle]').click();
    const t3 = await page.locator('[data-test-stat="time"]').innerText();
    await page.waitForTimeout(2600);
    check('pausing stops the poll', t3 === (await page.locator('[data-test-stat="time"]').innerText()));
    check('meta description from <Head>', (await page.locator('head meta[name="description"]').count()) >= 1);
  });

  await step('live props', async () => {
    // A second tab votes; this one hears it over Reverb and reloads the prop.
    const other = await context.newPage();
    await page.goto(BASE + '/ideas/5', { waitUntil: 'networkidle' });
    await other.goto(BASE + '/ideas/5', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    const before = Number(await page.locator('[data-test-votes]').innerText());
    await other.locator('[data-test-vote]').click();
    await page.waitForFunction((n) => Number(document.querySelector('[data-test-votes]').innerText) === n + 1, before, {
      timeout: 6000,
    });
    check('a vote in another tab shows up live', true, `${before} -> ${before + 1}`);
    await other.close();
  });

  await step('useHttp subscribe', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.locator('#email').fill('not an email');
    await page.locator('[data-test-subscribe] button').click();
    await page.locator('[data-test-error="email"]').waitFor({ timeout: 5000 });
    check('a 422 fills the errors', true, await page.locator('[data-test-error="email"]').innerText());
    await page.locator('#email').fill(`e2e-${BROWSER}-${Date.now()}@example.com`);
    await page.locator('[data-test-subscribe] button').click();
    await page.locator('[data-test-subscribed]').waitFor({ timeout: 5000 });
    check('subscribing stays on the page', new URL(page.url()).pathname === '/');
  });

  await step('prefetch on hover', async () => {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const prefetched = page.waitForRequest((r) => r.headers()['purpose'] === 'prefetch', { timeout: 3000 });
    await page.getByRole('navigation', { name: 'Main' }).getByText('Live').hover();
    const req = await prefetched;
    await settle();
    check('hovering a link prefetches it', true, req.url());
  });

  await step('404 page', async () => {
    const response = await page.goto(BASE + '/nope', {
      waitUntil: 'networkidle',
    });
    check(
      'unknown URL renders the Error page',
      response.status() === 404 && (await page.locator('[data-test-status]').innerText()) === '404',
    );
  });

  console.log(`${BROWSER}\n${results.join('\n')}`);
  console.log(errors.length ? `\nBrowser errors:\n${[...new Set(errors)].join('\n')}` : '\nNo browser errors.');
  await browser.close();

  if (results.some((line) => line.startsWith('FAIL'))) {
    process.exitCode = 1;
  }
})();
