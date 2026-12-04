// A minimal Inertia server, the same for the three apps: `node server.mjs <react|vue|ember> <port>`.
//
//   /?n=1000      the List page with n items (default 20)
//   /items/:id    the Show page
//   ?ssr=0        skip server rendering: the browser renders the first page itself
//
// A first load gets HTML (rendered by the app's SSR bundle, in this process); an Inertia visit (X-Inertia header)
// gets the page as JSON. Responses are gzipped, as a real server would send them.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const [app = 'ember', port = '4100'] = process.argv.slice(2);
const dist = fileURLToPath(new URL(`./dist/${app}/`, import.meta.url));
const manifest = JSON.parse(readFileSync(join(dist, 'client/.vite/manifest.json'), 'utf8'));
const entry = Object.values(manifest).find((chunk) => chunk.isEntry);
const render = (await import(pathToFileURL(join(dist, 'ssr/ssr.js')).href)).default;

const CATEGORIES = ['Product', 'Design', 'Engineering', 'Marketing', 'Support', 'Research'];
const WORDS = [
  'faster',
  'search',
  'onboarding',
  'export',
  'dark mode',
  'reports',
  'billing',
  'invites',
  'sync',
  'offline',
];

export const item = (id) => ({
  id,
  title: `Idea ${id}: ${WORDS[id % WORDS.length]} for ${WORDS[(id * 7) % WORDS.length]}`,
  category: CATEGORIES[id % CATEGORIES.length],
  votes: (id * 37) % 100,
});

function pageFor(url, referer) {
  const n = Math.min(Number(url.searchParams.get('n') ?? 20) || 20, 10000);
  const show = url.pathname.match(/^\/items\/(\d+)$/);

  if (show) {
    return {
      component: 'Show',
      props: { errors: {}, item: item(Number(show[1])), back: listUrl(referer) },
      url: url.pathname + url.search,
      version: '1',
    };
  }

  if (url.pathname === '/') {
    return {
      component: 'List',
      props: { errors: {}, title: `${n} ideas`, items: Array.from({ length: n }, (_, i) => item(i + 1)) },
      url: url.pathname + url.search,
      version: '1',
    };
  }

  return null;
}

// "Back" returns to the list the visit came from (with its size), which the browser names in the Referer header.
function listUrl(referer) {
  try {
    const from = new URL(referer);
    return from.pathname === '/' ? `/${from.search}` : '/';
  } catch {
    return '/';
  }
}

const assets = new Map();

function send(res, status, type, body, extra = {}) {
  const gz = gzipSync(body);
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Encoding': 'gzip',
    'Content-Length': gz.length,
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(gz);
}

const escapeJson = (page) => JSON.stringify(page).replace(/\//g, '\\/').replace(/</g, '\\u003c');

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  try {
    if (url.pathname.startsWith('/assets/')) {
      const file = url.pathname.slice(1);
      if (!assets.has(file)) assets.set(file, readFileSync(join(dist, 'client', file)));
      return send(res, 200, 'text/javascript', assets.get(file));
    }

    const page = pageFor(url, req.headers.referer);

    if (!page) {
      return send(res, 404, 'text/plain', 'Not found');
    }

    if (req.headers['x-inertia']) {
      return send(res, 200, 'application/json', JSON.stringify(page), { 'X-Inertia': 'true', Vary: 'X-Inertia' });
    }

    const ssr = url.searchParams.get('ssr') !== '0';
    const { head = [], body } = ssr
      ? await render(page)
      : { body: `<script data-page="app" type="application/json">${escapeJson(page)}</script><div id="app"></div>` };

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${app} bench</title>
<style>.actions, main li { display: flex; align-items: baseline; gap: 0.5em; }</style>
<script type="module" src="/${entry.file}"></script>
${head.join('\n')}
</head>
<body>
${body}
</body>
</html>`;

    send(res, 200, 'text/html; charset=utf-8', html, { Vary: 'X-Inertia' });
  } catch (error) {
    console.error(error);
    send(res, 500, 'text/plain', String(error?.stack ?? error));
  }
}).listen(Number(port), '127.0.0.1', () => console.log(`${app} on http://127.0.0.1:${port}`));
