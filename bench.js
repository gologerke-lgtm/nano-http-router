import { performance } from 'node:perf_hooks';
import { RadixTree } from './radix.js';

const tree = new RadixTree();
const routes = [
  ['GET', '/'],
  ['GET', '/health'],
  ['GET', '/api/v1/users'],
  ['POST', '/api/v1/users'],
  ['GET', '/api/v1/users/:id'],
  ['PUT', '/api/v1/users/:id'],
  ['GET', '/api/v1/users/:id/posts/:postId'],
  ['GET', '/api/v1/orgs/:org/teams/:team/members'],
  ['GET', '/static/*filepath'],
];

for (const [m, p] of routes) tree.insert(m, p, () => {});

const lookups = [
  ['GET', '/health'],
  ['GET', '/api/v1/users/98765'],
  ['GET', '/api/v1/users/98765/posts/4321'],
  ['GET', '/api/v1/orgs/acme/teams/core/members'],
  ['GET', '/static/assets/js/app.min.js'],
];

const N = 200_000;
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const [m, p] = lookups[i % lookups.length];
  tree.lookup(m, p);
}
const ms = performance.now() - t0;

console.log('=== nano-http-router RadixTree Benchmark ===');
console.log(`${N.toLocaleString()} route lookups: ${ms.toFixed(1)}ms (${Math.round((N / ms) * 1000).toLocaleString()} lookups/sec)`);
