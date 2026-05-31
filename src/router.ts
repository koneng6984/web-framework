import { RouteHandler, RouteMatch, ParsedRoute } from './types';

export class Router {
  private routes: Map<string, ParsedRoute[]> = new Map();

  private parseRoute(path: string): { pattern: RegExp; keys: string[] } {
    const keys: string[] = [];
    const pattern = path
      .replace(/\//g, '\\/')
      .replace(/:(\w+)/g, (_, key) => {
        keys.push(key);
        return '([^\\/]+)';
      })
      .replace(/\*/g, '(.*)');

    return {
      pattern: new RegExp(`^${pattern}$`),
      keys,
    };
  }

  private addRoute(method: string, path: string, handler: RouteHandler): void {
    const { pattern, keys } = this.parseRoute(path);
    const routes = this.routes.get(method) || [];
    routes.push({ pattern, keys, handler });
    this.routes.set(method, routes);
  }

  get(path: string, handler: RouteHandler): void {
    this.addRoute('GET', path, handler);
  }

  post(path: string, handler: RouteHandler): void {
    this.addRoute('POST', path, handler);
  }

  put(path: string, handler: RouteHandler): void {
    this.addRoute('PUT', path, handler);
  }

  delete(path: string, handler: RouteHandler): void {
    this.addRoute('DELETE', path, handler);
  }

  patch(path: string, handler: RouteHandler): void {
    this.addRoute('PATCH', path, handler);
  }

  options(path: string, handler: RouteHandler): void {
    this.addRoute('OPTIONS', path, handler);
  }

  head(path: string, handler: RouteHandler): void {
    this.addRoute('HEAD', path, handler);
  }

  match(method: string, path: string): RouteMatch | null {
    const routes = this.routes.get(method);
    if (!routes) return null;

    for (const route of routes) {
      const match = path.match(route.pattern);
      if (match) {
        const params: Record<string, string> = {};
        route.keys.forEach((key, index) => {
          params[key] = match[index + 1];
        });
        return { handler: route.handler, params };
      }
    }

    return null;
  }
}
