import test from 'node:test';
import assert from 'node:assert/strict';
import { NanoRouter, HttpError } from './router.js';

test('NanoRouter executes onion middleware, scoped groups, JSON bodies, and 404/405 responses', async () => {
  const app = new NanoRouter();
  const trace = [];

  app.use(async (ctx, next) => {
    trace.push('global:before');
    await next();
    trace.push('global:after');
  });

  app.group('/api/v1', (v1) => {
    v1.use(async (ctx, next) => {
      ctx.state.tenant = 'nairobi-edge';
      await next();
    });

    v1.post('/items/:category', async (ctx) => {
      const body = await ctx.json();
      ctx.sendJson(
        {
          tenant: ctx.state.tenant,
          category: ctx.params.category,
          filter: ctx.query.filter ?? null,
          received: body,
        },
        201
      );
    });

    v1.get('/boom', () => {
      throw new HttpError(422, 'Validation Failed', { field: 'email' });
    });
  });

  const addr = await app.listen();
  const baseUrl = `http://${addr.address}:${addr.port}`;

  try {
    const r1 = await fetch(`${baseUrl}/api/v1/items/servers?filter=active`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ count: 3 }),
    });
    assert.equal(r1.status, 201);
    assert.deepEqual(await r1.json(), {
      tenant: 'nairobi-edge',
      category: 'servers',
      filter: 'active',
      received: { count: 3 },
    });
    assert.deepEqual(trace, ['global:before', 'global:after']);

    // 405 Method Not Allowed with Allow header
    const r405 = await fetch(`${baseUrl}/api/v1/items/servers`, { method: 'DELETE' });
    assert.equal(r405.status, 405);
    assert.equal(r405.headers.get('allow'), 'POST');

    // 422 HttpError formatting
    const r422 = await fetch(`${baseUrl}/api/v1/boom`);
    assert.equal(r422.status, 422);
    assert.deepEqual(await r422.json(), {
      error: 'Validation Failed',
      details: { field: 'email' },
    });

    // 404 Not Found
    const r404 = await fetch(`${baseUrl}/nonexistent`);
    assert.equal(r404.status, 404);
  } finally {
    await app.close();
  }
});
