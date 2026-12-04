// Formats benchmark results into readable terminal tables.
// Run directly (`node summary.mjs [results/results.json]`) or imported by `run.mjs` and `ssr-table.mjs`.
import { readFileSync } from 'node:fs';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

export function systemInfo() {
  const cpuList = cpus();
  return {
    cpu: cpuList[0]?.model?.trim() ?? 'unknown',
    cores: cpuList.length,
    ramGB: +(totalmem() / 1024 / 1024 / 1024).toFixed(1),
    os: `${platform()} ${release()} (${arch()})`,
    node: process.version,
  };
}

const ms = (v, digits = 1) => (typeof v === 'number' ? `${v.toFixed(digits)} ms` : '—');
const kb = (v) => (typeof v === 'number' ? `${(v / 1024).toFixed(1)} kB` : '—');
const mb = (v) => (typeof v === 'number' ? `${v.toFixed(1)} MB` : '—');
const int = (v) => (typeof v === 'number' ? Math.round(v).toLocaleString('en-US') : '—');

function printTable(title, columns, rows) {
  console.log(`\n${title}`);
  const widths = columns.map((col, i) => Math.max(col.label.length, ...rows.map((row) => String(row[i] ?? '').length)));
  const pad = (val, i) =>
    columns[i].align === 'left' ? String(val).padEnd(widths[i]) : String(val).padStart(widths[i]);
  const header = columns.map((col, i) => pad(col.label, i)).join('  ');
  const rule = widths.map((w) => '─'.repeat(w)).join('  ');
  console.log(header);
  console.log(rule);
  for (const row of rows) {
    console.log(row.map((val, i) => pad(val, i)).join('  '));
  }
}

export function printSystem(sys = systemInfo()) {
  console.log(`System: ${sys.cpu} (${sys.cores} cores) · ${sys.ramGB} GB RAM · ${sys.os} · Node ${sys.node}`);
}

export function printSsrTable(ssrByApp) {
  const entries = Object.entries(ssrByApp).filter(([, ssr]) => ssr?.sizes);
  if (!entries.length) return;

  printTable(
    'SSR (isolated Node processes)',
    [
      { label: 'App', align: 'left' },
      { label: '20 p50' },
      { label: '20 req/s' },
      { label: '1k p50' },
      { label: '1k p95' },
      { label: '1k req/s' },
      { label: '1k HTML' },
      { label: 'RSS' },
    ],
    entries.map(([app, ssr]) => [
      app,
      ms(ssr.sizes[20]?.p50, 2),
      int(ssr.sizes[20]?.perSecond),
      ms(ssr.sizes[1000]?.p50, 2),
      ms(ssr.sizes[1000]?.p95, 2),
      int(ssr.sizes[1000]?.perSecond),
      kb(ssr.sizes[1000]?.htmlBytes),
      mb(ssr.rssMB),
    ]),
  );
}

export function printResults(results) {
  if (results.system) {
    printSystem(results.system);
  } else {
    console.log(`Node ${results.node ?? process.version}${results.date ? ` · ${results.date}` : ''}`);
  }

  const apps = Object.entries(results.apps ?? {});
  if (!apps.length) return;

  const bundleRows = apps
    .filter(([, a]) => a.bundle)
    .map(([app, a]) => [app, kb(a.bundle.raw), kb(a.bundle.gzip), kb(a.bundle.brotli), int(a.bundle.files?.length)]);

  if (bundleRows.length) {
    printTable(
      'Client Bundle',
      [{ label: 'App', align: 'left' }, { label: 'Raw' }, { label: 'Gzip' }, { label: 'Brotli' }, { label: 'Files' }],
      bundleRows,
    );
  }

  printSsrTable(Object.fromEntries(apps.map(([app, a]) => [app, a.ssr])));

  for (const [profile, label] of [
    ['desktop', 'Browser — Desktop (1,000 rows)'],
    ['mobile', 'Browser — Mobile 4x CPU / Slow 4G (1,000 rows)'],
  ]) {
    const rows = apps
      .filter(([, a]) => a.browser?.[profile]?.[1000])
      .map(([app, a]) => {
        const b = a.browser[profile][1000];
        return [
          app,
          ms(b.fcp, 0),
          ms(b.interactive, 0),
          ms(b.tbt, 0),
          ms(b.voteOne, 1),
          ms(b.reverse, 1),
          ms(b.visitBack, 1),
          int(b.domNodes),
          mb(b.heapAfterLoadMB),
        ];
      });

    if (rows.length) {
      printTable(
        label,
        [
          { label: 'App', align: 'left' },
          { label: 'FCP' },
          { label: 'Interactive' },
          { label: 'TBT' },
          { label: 'voteOne' },
          { label: 'reverse' },
          { label: 'visitBack' },
          { label: 'DOM nodes' },
          { label: 'Heap' },
        ],
        rows,
      );
    }
  }

  console.log('');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const file = process.argv[2] ?? `${here}results/results.json`;
  printResults(JSON.parse(readFileSync(file, 'utf8')));
}
