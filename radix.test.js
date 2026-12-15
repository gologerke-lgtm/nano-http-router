import test from 'node:test';
import assert from 'node:assert/strict';
import { RadixTree } from './radix.js';

test('RadixTree resolves static, :param, and *wildcard routes with proper priority', () => {
  const tree = new RadixTree();
  tree.insert('GET', '/', 'root');
  tree.insert('GET', '/users/me', 'static-me');
  tree.insert('GET', '/users/:id', 'param-user');
  tree.insert('GET', '/users/:id/posts/:postId', 'nested-post');
  tree.insert('GET', '/assets/*filepath', 'wildcard-assets');

  assert.equal(tree.lookup('GET', '/').handler, 'root');
  assert.equal(tree.lookup('GET', '/users/me').handler, 'static-me');

  const u = tree.lookup('GET', '/users/42');
  assert.equal(u.handler, 'param-user');
  assert.deepEqual({ ...u.params }, { id: '42' });

  const p = tree.lookup('GET', '/users/42/posts/hello%20world');
  assert.equal(p.handler, 'nested-post');
  assert.deepEqual({ ...p.params }, { id: '42', postId: 'hello world' });

  const a = tree.lookup('GET', '/assets/js/v1/app.bundle.js');
  assert.equal(a.handler, 'wildcard-assets');
  assert.deepEqual({ ...a.params }, { filepath: 'js/v1/app.bundle.js' });
});

test('RadixTree backtracks when static prefix fails and reports 405 allowedMethods', () => {
  const tree = new RadixTree();
  tree.insert('GET', '/orgs/acme/billing', 'acme-billing');
  tree.insert('GET', '/orgs/:org/members', 'org-members');
  tree.insert('POST', '/orgs/:org/members', 'create-member');

  // Matches /orgs/acme statically first, then backtracks to /orgs/:org/members
  const hit = tree.lookup('GET', '/orgs/acme/members');
  assert.equal(hit.matched, true);
  assert.equal(hit.handler, 'org-members');
  assert.deepEqual({ ...hit.params }, { org: 'acme' });

  const wrongMethod = tree.lookup('DELETE', '/orgs/acme/members');
  assert.equal(wrongMethod.matched, false);
  assert.deepEqual(wrongMethod.allowedMethods.sort(), ['GET', 'POST']);
});

test('RadixTree rejects conflicting parameter names and mid-path wildcards', () => {
  const tree = new RadixTree();
  tree.insert('GET', '/items/:id', 'h1');
  assert.throws(() => tree.insert('GET', '/items/:itemId', 'h2'), /Conflicting parameter names/);
  assert.throws(() => tree.insert('GET', '/files/*path/edit', 'h3'), /final segment/);
});
