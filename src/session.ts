import * as crypto from 'crypto';
import { Request, Response } from './http';
import { Middleware } from './types';

export interface SessionConfig {
  secret: string;
  name?: string;
  maxAge?: number;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
  rolling?: boolean;
}

export interface SessionData {
  id: string;
  data: Record<string, any>;
  createdAt: number;
  lastAccess: number;
}

export class SessionStore {
  private sessions: Map<string, SessionData> = new Map();

  get(id: string): SessionData | undefined {
    const session = this.sessions.get(id);
    if (session) {
      session.lastAccess = Date.now();
    }
    return session;
  }

  set(id: string, data: SessionData): void {
    this.sessions.set(id, data);
  }

  destroy(id: string): void {
    this.sessions.delete(id);
  }

  clear(): void {
    this.sessions.clear();
  }

  cleanup(maxAge: number): void {
    const now = Date.now();
    for (const [id, session] of this.sessions.entries()) {
      if (now - session.lastAccess > maxAge) {
        this.sessions.delete(id);
      }
    }
  }
}

export class Session {
  private store: SessionStore;
  private config: SessionConfig;
  public id: string;
  public data: Record<string, any>;

  constructor(store: SessionStore, config: SessionConfig, id?: string) {
    this.store = store;
    this.config = config;
    this.id = id || this.generateId();
    this.data = {};

    if (id) {
      const session = store.get(id);
      if (session) {
        this.data = session.data;
      }
    }
  }

  private generateId(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  get(key: string): any {
    return this.data[key];
  }

  set(key: string, value: any): void {
    this.data[key] = value;
  }

  delete(key: string): void {
    delete this.data[key];
  }

  destroy(): void {
    this.store.destroy(this.id);
    this.data = {};
  }

  save(): void {
    const sessionData: SessionData = {
      id: this.id,
      data: this.data,
      createdAt: Date.now(),
      lastAccess: Date.now(),
    };
    this.store.set(this.id, sessionData);
  }

  regenerate(): void {
    this.store.destroy(this.id);
    this.id = this.generateId();
    this.data = {};
  }
}

export function session(config: SessionConfig): Middleware {
  const store = new SessionStore();
  const name = config.name || 'sessionId';
  const maxAge = config.maxAge || 86400000;

  setInterval(() => {
    store.cleanup(maxAge);
  }, 3600000);

  return (req: Request, res: Response, next: () => void) => {
    const cookies = parseCookies(req.get('cookie') as string);
    const sessionId = cookies[name];

    const sess = new Session(store, config, sessionId);
    (req as any).session = sess;

    const originalSend = res.send.bind(res);
    res.send = function(data: string | Buffer) {
      sess.save();

      const cookieValue = `${name}=${sess.id}`;
      const options: string[] = [];

      if (config.maxAge) options.push(`Max-Age=${Math.floor(config.maxAge / 1000)}`);
      if (config.secure) options.push('Secure');
      if (config.httpOnly !== false) options.push('HttpOnly');
      if (config.sameSite) options.push(`SameSite=${config.sameSite}`);
      options.push('Path=/');

      const cookie = [cookieValue, ...options].join('; ');
      res.header('Set-Cookie', cookie);

      originalSend(data);
    };

    next();
  };
}

function parseCookies(cookieHeader: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const [key, value] = pair.trim().split('=');
    if (key && value) {
      cookies[key] = decodeURIComponent(value);
    }
  }

  return cookies;
}

export class RedisSessionStore extends SessionStore {
  private client: any;

  constructor(redisClient: any) {
    super();
    this.client = redisClient;
  }

  async get(id: string): Promise<SessionData | undefined> {
    const data = await this.client.get(`session:${id}`);
    if (data) {
      return JSON.parse(data);
    }
    return undefined;
  }

  async set(id: string, data: SessionData): Promise<void> {
    await this.client.set(`session:${id}`, JSON.stringify(data));
  }

  async destroy(id: string): Promise<void> {
    await this.client.del(`session:${id}`);
  }
}
