import * as http from 'http';
import * as url from 'url';
import { ApplicationConfig } from './types';

export class Request {
  public body: any = {};
  public params: Record<string, string> = {};
  public query: Record<string, any>;
  public headers: http.IncomingHttpHeaders;
  public method: string;
  public url: string;
  public path: string;
  public raw: http.IncomingMessage;
  private config: ApplicationConfig;

  constructor(req: http.IncomingMessage, parsedUrl: url.UrlWithParsedQuery, config: ApplicationConfig) {
    this.raw = req;
    this.config = config;
    this.method = req.method || 'GET';
    this.url = req.url || '/';
    this.path = parsedUrl.pathname || '/';
    this.query = parsedUrl.query as Record<string, any>;
    this.headers = req.headers;
  }

  get(header: string): string | string[] | undefined {
    return this.headers[header.toLowerCase()];
  }

  ip(): string {
    if (this.config.trustProxy) {
      const forwarded = this.headers['x-forwarded-for'];
      if (forwarded) {
        return Array.isArray(forwarded) ? forwarded[0] : forwarded.split(',')[0].trim();
      }
    }
    return this.raw.socket.remoteAddress || '';
  }

  protocol(): string {
    if (this.config.trustProxy) {
      const proto = this.headers['x-forwarded-proto'];
      if (proto) {
        return Array.isArray(proto) ? proto[0] : proto;
      }
    }
    return this.raw.socket.encrypted ? 'https' : 'http';
  }

  hostname(): string {
    const host = this.headers.host;
    if (!host) return '';
    return Array.isArray(host) ? host[0].split(':')[0] : host.split(':')[0];
  }

  is(type: string): boolean {
    const contentType = this.headers['content-type'];
    if (!contentType) return false;
    const ct = Array.isArray(contentType) ? contentType[0] : contentType;
    return ct.includes(type);
  }
}

export class Response {
  private res: http.ServerResponse;
  public headersSent: boolean = false;
  private statusCode: number = 200;

  constructor(res: http.ServerResponse) {
    this.res = res;
  }

  status(code: number): this {
    this.statusCode = code;
    return this;
  }

  header(name: string, value: string | string[]): this {
    this.res.setHeader(name, value);
    return this;
  }

  type(contentType: string): this {
    return this.header('Content-Type', contentType);
  }

  json(data: any): void {
    this.type('application/json');
    this.send(JSON.stringify(data));
  }

  send(data: string | Buffer): void {
    if (this.headersSent) return;

    this.res.writeHead(this.statusCode);
    this.res.end(data);
    this.headersSent = true;
  }

  redirect(url: string, status: number = 302): void {
    this.status(status);
    this.header('Location', url);
    this.send('');
  }

  cookie(name: string, value: string, options: any = {}): this {
    const opts = {
      path: options.path || '/',
      httpOnly: options.httpOnly !== false,
      secure: options.secure || false,
      maxAge: options.maxAge,
      domain: options.domain,
      sameSite: options.sameSite || 'Lax',
    };

    let cookie = `${name}=${encodeURIComponent(value)}`;
    if (opts.maxAge) cookie += `; Max-Age=${opts.maxAge}`;
    if (opts.domain) cookie += `; Domain=${opts.domain}`;
    if (opts.path) cookie += `; Path=${opts.path}`;
    if (opts.secure) cookie += '; Secure';
    if (opts.httpOnly) cookie += '; HttpOnly';
    if (opts.sameSite) cookie += `; SameSite=${opts.sameSite}`;

    const existing = this.res.getHeader('Set-Cookie');
    if (existing) {
      const cookies = Array.isArray(existing) ? existing : [existing];
      this.res.setHeader('Set-Cookie', [...cookies, cookie]);
    } else {
      this.res.setHeader('Set-Cookie', cookie);
    }

    return this;
  }

  clearCookie(name: string, options: any = {}): this {
    return this.cookie(name, '', { ...options, maxAge: 0 });
  }
}
