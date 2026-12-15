# nano-http-router

Zero-dependency Radix-Tree HTTP router, composable onion middleware pipeline, and `node:http` server wrapper for Node.js.

## Features

- **Radix Tree URL Matcher:** Priority resolution (`static > :param > *wildcard`) with automatic backtracking and `405 Method Not Allowed` (`Allow` header) detection.
- **Composable Middleware & Groups:** `await next()` onion execution, scoped `group('/api/v1', ...)` sub-routers, JSON/text body helpers with payload limits, and structured `HttpError` handling.

## Quick Start

    npm test
    npm run bench
