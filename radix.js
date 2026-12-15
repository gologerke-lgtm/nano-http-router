function normalizePath(rawPath) {
  if (!rawPath || rawPath === '/') return [];
  const trimmed = rawPath.replace(/^\/+|\/+$/g, '');
  return trimmed ? trimmed.split('/') : [];
}

class RadixNode {
  constructor(segment = '') {
    this.segment = segment;
    this.staticChildren = new Map(); // exact segment -> RadixNode
    this.paramChild = null; // RadixNode for :param
    this.paramName = null;
    this.wildcardChild = null; // RadixNode for *wildcard
    this.wildcardName = null;
    this.handlers = new Map(); // HTTP METHOD -> handler/payload
  }
}

export class RadixTree {
  constructor() {
    this.root = new RadixNode('');
  }

  insert(method, path, handler) {
    const upperMethod = method.toUpperCase();
    const segments = normalizePath(path);
    let node = this.root;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];

      if (seg.startsWith('*')) {
        if (i !== segments.length - 1) {
          throw new Error(`Wildcard segment "${seg}" must be the final segment in "${path}"`);
        }
        const name = seg.slice(1) || 'wildcard';
        if (!node.wildcardChild) {
          node.wildcardChild = new RadixNode(seg);
          node.wildcardName = name;
        } else if (node.wildcardName !== name) {
          throw new Error(
            `Conflicting wildcard names ":${node.wildcardName}" vs "*${name}" at "${path}"`
          );
        }
        node = node.wildcardChild;
        break;
      }

      if (seg.startsWith(':')) {
        const name = seg.slice(1);
        if (!name) throw new Error(`Empty parameter name in "${path}"`);
        if (!node.paramChild) {
          node.paramChild = new RadixNode(seg);
          node.paramName = name;
        } else if (node.paramName !== name) {
          throw new Error(
            `Conflicting parameter names ":${node.paramName}" vs ":${name}" at "${path}"`
          );
        }
        node = node.paramChild;
        continue;
      }

      let next = node.staticChildren.get(seg);
      if (!next) {
        next = new RadixNode(seg);
        node.staticChildren.set(seg, next);
      }
      node = next;
    }

    if (node.handlers.has(upperMethod)) {
      throw new Error(`Duplicate route registered for ${upperMethod} "${path}"`);
    }
    node.handlers.set(upperMethod, handler);
  }

  lookup(method, path) {
    const upperMethod = method.toUpperCase();
    const segments = normalizePath(path);
    const params = Object.create(null);

    const matchedNode = this.#search(this.root, segments, 0, upperMethod, params);
    if (!matchedNode) {
      // Check if path exists under another HTTP method (for 405 Method Not Allowed)
      const allowedMethods = this.#findAllowedMethods(this.root, segments, 0);
      return {
        matched: false,
        allowedMethods,
      };
    }

    return {
      matched: true,
      handler: matchedNode.handlers.get(upperMethod),
      params,
    };
  }

  #search(node, segments, idx, method, params) {
    if (idx === segments.length) {
      if (node.handlers.has(method)) return node;
      // Support empty wildcard match at trailing edge (e.g., /files/*path matching /files)
      if (node.wildcardChild && node.wildcardChild.handlers.has(method)) {
        params[node.wildcardName] = '';
        return node.wildcardChild;
      }
      return null;
    }

    const seg = segments[idx];

    // 1. Highest priority: exact static segment
    const staticNext = node.staticChildren.get(seg);
    if (staticNext) {
      const hit = this.#search(staticNext, segments, idx + 1, method, params);
      if (hit) return hit;
    }

    // 2. Second priority: named :param segment
    if (node.paramChild) {
      const prevVal = params[node.paramName];
      params[node.paramName] = decodeURIComponent(seg);
      const hit = this.#search(node.paramChild, segments, idx + 1, method, params);
      if (hit) return hit;
      if (prevVal === undefined) delete params[node.paramName];
      else params[node.paramName] = prevVal;
    }

    // 3. Lowest priority: catch-all *wildcard
    if (node.wildcardChild && node.wildcardChild.handlers.has(method)) {
      params[node.wildcardName] = segments.slice(idx).map(decodeURIComponent).join('/');
      return node.wildcardChild;
    }

    return null;
  }

  #findAllowedMethods(node, segments, idx) {
    const methods = new Set();
    const collect = (curr, i) => {
      if (i === segments.length) {
        for (const m of curr.handlers.keys()) methods.add(m);
        return;
      }
      const seg = segments[i];
      if (curr.staticChildren.has(seg)) collect(curr.staticChildren.get(seg), i + 1);
      if (curr.paramChild) collect(curr.paramChild, i + 1);
      if (curr.wildcardChild) {
        for (const m of curr.wildcardChild.handlers.keys()) methods.add(m);
      }
    };
    collect(node, idx);
    return Array.from(methods);
  }
}
