import http from 'node:http';
import { RadixTree } from './radix.js';

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export class NanoRouter {
  constructor(options = {}) {
    this.tree = new RadixTree();
    this.middlewares = [];
    this.prefix = options.prefix ?? '';
    this.maxBodyBytes = options.maxBodyBytes ?? 1024 * 1024; // 1 MB
    this.server = null;
  }

  use(fn) {
    if (typeof fn !== 'function') throw new Error('Middleware must be a function');
    this.middlewares.push(fn);
    return this;
  }

  group(prefix, defineRoutes) {
    const cleanPrefix = `${this.prefix}/${prefix}`.replace(/\/+/g, '/').replace(/\/$/, '');
    const sub = {
      use: (mw) => {
        // Scoped middleware runs only when path starts with cleanPrefix
        this.use(async (ctx, next) => {
          if (ctx.path === cleanPrefix || ctx.path.startsWith(`${cleanPrefix}/`)) {
            return mw(ctx, next);
          }
          return next();
        });
        return sub;
      },
      on: (method, path, ...handlers) => {
        const fullPath = `${cleanPrefix}/${path}`.replace(/\/+/g, '/') || '/';
        this.on(method, fullPath, ...handlers);
        return sub;
      },
      get: (path, ...h) => sub.on('GET', path, ...h),
      post: (path, ...h) => sub.on('POST', path, ...h),
      put: (path, ...h) => sub.on('PUT', path, ...h),
      patch: (path, ...h) => sub.on('PATCH', path, ...h),
      delete: (path, ...h) => sub.on('DELETE', path, ...h),
    };
    defineRoutes(sub);
    return this;
  }

  on(method, path, ...handlers) {
    if (handlers.length === 0) throw new Error('At least one route handler is required');
    const fullPath = `${this.prefix}/${path}`.replace(/\/+/g, '/') || '/';
    this.tree.insert(method, fullPath, handlers);
    return this;
  }

  get(path, ...h) { return this.on('GET', path, ...h); }
  post(path, ...h) { return this.on('POST', path, ...h); }
  put(path, ...h) { return this.on('PUT', path, ...h); }
  patch(path, ...h) { return this.on('PATCH', path, ...h); }
  delete(path, ...h) { return this.on('DELETE', path, ...h); }

  #buildContext(req, res) {
    const urlObj = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`);
    let cachedBody = undefined;

    const ctx = {
      req,
      res,
      method: (req.method ?? 'GET').toUpperCase(),
      path: urlObj.pathname,
      query: Object.fromEntries(urlObj.searchParams.entries()),
      params: Object.create(null),
      state: Object.create(null),

      async text() {
        if (cachedBody !== undefined) return cachedBody;
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > this.maxBodyBytes) {
            throw new HttpError(413, 'Payload Too Large');
          }
          chunks.push(chunk);
        }
        cachedBody = Buffer.concat(chunks).toString('utf8');
        return cachedBody;
      },

      async json() {
        const raw = await ctx.text();
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          throw new HttpError(400, 'Invalid JSON body');
        }
      },

      sendJson(data, status = 200) {
        if (res.writableEnded) return;
        const payload = JSON.stringify(data);
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'content-length': Buffer.byteLength(payload),
        });
        res.end(payload);
      },

      sendText(text, status = 200) {
        if (res.writableEnded) return;
        const payload = String(text);
        res.writeHead(status, {
          'content-type': 'text/plain; charset=utf-8',
          'content-length': Buffer.byteLength(payload),
        });
        res.end(payload);
      },
    };

    ctx.maxBodyBytes = this.maxBodyBytes;
    return ctx;
  }

  async handle(req, res) {
    const ctx = this.#buildContext(req, res);

    const routeDispatcher = async () => {
      const match = this.tree.lookup(ctx.method, ctx.path);
      if (!match.matched) {
        if (match.allowedMethods.length > 0) {
          res.setHeader('allow', match.allowedMethods.join(', '));
          throw new HttpError(405, 'Method Not Allowed', { allowed: match.allowedMethods });
        }
        throw new HttpError(404, 'Not Found');
      }

      ctx.params = match.params;
      const routeChain = match.handler;
      let idx = -1;
      const runRouteChain = async (i) => {
        if (i <= idx) throw new Error('next() called multiple times');
        idx = i;
        const fn = routeChain[i];
        if (!fn) return;
        return fn(ctx, () => runRouteChain(i + 1));
      };
      return runRouteChain(0);
    };

    const chain = [...this.middlewares, routeDispatcher];
    let index = -1;
    const dispatch = async (i) => {
      if (i <= index) throw new Error('next() called multiple times');
      index = i;
      const fn = chain[i];
      if (!fn) return;
      return fn(ctx, () => dispatch(i + 1));
    };

    try {
      await dispatch(0);
      if (!res.writableEnded) {
        res.writeHead(204);
        res.end();
      }
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const body = {
        error: err instanceof HttpError ? err.message : 'Internal Server Error',
        ...(err instanceof HttpError && err.details ? { details: err.details } : {}),
      };
      ctx.sendJson(body, status);
    }
  }

  listen(port = 0, host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handle(req, res));
      this.server.once('error', reject);
      this.server.listen(port, host, () => {
        this.server.removeListener('error', reject);
        resolve(this.server.address());
      });
    });
  }

  close() {
    return new Promise((resolve, reject) => {
      if (!this.server) return resolve();
      this.server.close((err) => {
        this.server = null;
        if (err) reject(err);
        else resolve();
      });
    });
  }
}
