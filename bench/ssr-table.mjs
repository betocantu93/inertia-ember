// Runs SSR benchmarks for React, Vue, and Ember in isolated Node processes and prints a readable table.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { printSsrTable, printSystem } from './summary.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const apps = process.argv.slice(2);
const targets = apps.length ? apps : ['react', 'vue', 'ember'];

const ssrByApp = {};
for (const app of targets) {
  const output = execFileSync(process.execPath, ['--expose-gc', `${here}ssr-bench.mjs`, app], { encoding: 'utf8' });
  ssrByApp[app] = JSON.parse(output.trim().split('\n').pop());
}

printSystem();
printSsrTable(ssrByApp);
console.log('');
