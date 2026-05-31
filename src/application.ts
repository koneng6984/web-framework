import * as http from 'http';
import * as url from 'url';
import { Router } from './router';
import { Request, Response } from './http';
import { Middleware, ApplicationConfig } from './types';

export class Application {
  private server: http.Server | null = null;
  private router: Router;
  private middlewares: Middleware[] = [];
  private config: ApplicationConfig;

  constructor(config: ApplicationConfig = {}) {
    this.config = {
      port: config.port || 3000,
      host: config.host || '0.0.0.0',
      trustProxy: config.trustProxy || false,
      maxBodySize: config.maxBodySize || 1048576,
    };
    this.router = new Router();
  }

  use(middleware: Middleware): this {
    this.middlewares.push(middleware);
    return this;
  }

  get(path: string, handler: any): this {
    this.router.get(path, handler);
    return this;
  }

  post(path: string, handler: any): this {
    this.router.post(path, handler);
    return this;
  }

  put(path: string, handler: any): this {
    this.router.put(path, handler);
    return this;
  }

  delete(path: string, handler: any): this {
    this.router.delete(path, handler);
    return this;
  }

  patch(path: string, handler: any): this {
    this.router.patch(path, handler);
    return this;
  }

  options(path: string, handler: any): this {
    this.router.options(path, handler);
    return this;
  }

  head(path: string, handler: any): this {
    this.router.head(path, handler);
    return this;
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const parsedUrl = url.parse(req.url || '/', true);
    const request = new Request(req, parsedUrl, this.config);
    const response = new Response(res);

    try {
      await this.parseBody(request);
      await this.runMiddlewares(request, response);

      if (!response.headersSent) {
        const match = this.router.match(req.method || 'GET', parsedUrl.pathname || '/');
        if (match) {
          request.params = match.params;
          await match.handler(request, response);
        } else {
          response.status(404).json({ error: 'Not Found' });
        }
      }
    } catch (error) {
      if (!response.headersSent) {
        console.error('Request error:', error);
        response.status(500).json({ error: 'Internal Server Error' });
      }
    }
  }

  private async parseBody(req: Request): Promise<void> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;

      req.raw.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > this.config.maxBodySize!) {
          req.raw.destroy();
          reject(new Error('Request body too large'));
          return;
        }
        chunks.push(chunk);
      });

      req.raw.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const contentType = req.headers['content-type'] || '';

        if (contentType.includes('application/json')) {
          try {
            req.body = JSON.parse(buffer.toString());
          } catch {
            req.body = {};
          }
        } else if (contentType.includes('application/x-www-form-urlencoded')) {
          req.body = this.parseUrlEncoded(buffer.toString());
        } else {
          req.body = buffer.toString();
        }
        resolve();
      });

      req.raw.on('error', reject);
    });
  }

  private parseUrlEncoded(str: string): Record<string, any> {
    const result: Record<string, any> = {};
    const pairs = str.split('&');
    for (const pair of pairs) {
      const [key, value] = pair.split('=');
      if (key) {
        result[decodeURIComponent(key)] = decodeURIComponent(value || '');
      }
    }
    return result;
  }

  private async runMiddlewares(req: Request, res: Response): Promise<void> {
    let index = 0;

    const next = async (): Promise<void> => {
      if (index >= this.middlewares.length) return;
      const middleware = this.middlewares[index++];
      await middleware(req, res, next);
    };

    await next();
  }

  listen(port?: number, host?: string, callback?: () => void): http.Server {
    const listenPort = port || this.config.port!;
    const listenHost = host || this.config.host!;

    this.server = http.createServer((req, res) => {
      this.handleRequest(req, res).catch(err => {
        console.error('Unhandled error:', err);
        if (!res.headersSent) {
          res.writeHead(500);
          res.end('Internal Server Error');
        }
      });
    });

    this.server.listen(listenPort, listenHost, () => {
      if (callback) callback();
    });

    return this.server;
  }

  close(callback?: (err?: Error) => void): void {
    if (this.server) {
      this.server.close(callback);
    }
  }
}
