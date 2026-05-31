import * as crypto from 'crypto';
import { Request, Response } from './http';
import { Middleware } from './types';

export interface AuthConfig {
  secret: string;
  algorithm?: string;
  expiresIn?: number;
  issuer?: string;
}

export interface TokenPayload {
  sub: string;
  iat: number;
  exp?: number;
  iss?: string;
  [key: string]: any;
}

export class JWT {
  private config: AuthConfig;

  constructor(config: AuthConfig) {
    this.config = {
      algorithm: 'HS256',
      expiresIn: 3600,
      ...config,
    };
  }

  sign(payload: Record<string, any>): string {
    const header = {
      alg: this.config.algorithm,
      typ: 'JWT',
    };

    const now = Math.floor(Date.now() / 1000);
    const tokenPayload: TokenPayload = {
      ...payload,
      iat: now,
      exp: this.config.expiresIn ? now + this.config.expiresIn : undefined,
      iss: this.config.issuer,
    };

    const encodedHeader = this.base64UrlEncode(JSON.stringify(header));
    const encodedPayload = this.base64UrlEncode(JSON.stringify(tokenPayload));
    const signature = this.createSignature(`${encodedHeader}.${encodedPayload}`);

    return `${encodedHeader}.${encodedPayload}.${signature}`;
  }

  verify(token: string): TokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, signature] = parts;
    const expectedSignature = this.createSignature(`${encodedHeader}.${encodedPayload}`);

    if (signature !== expectedSignature) return null;

    const payload: TokenPayload = JSON.parse(this.base64UrlDecode(encodedPayload));

    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return payload;
  }

  private createSignature(data: string): string {
    const hmac = crypto.createHmac('sha256', this.config.secret);
    hmac.update(data);
    return this.base64UrlEncode(hmac.digest('base64'));
  }

  private base64UrlEncode(str: string): string {
    return Buffer.from(str)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
  }

  private base64UrlDecode(str: string): string {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    return Buffer.from(base64, 'base64').toString('utf-8');
  }
}

export function authenticate(config: AuthConfig): Middleware {
  const jwt = new JWT(config);

  return (req: Request, res: Response, next: () => void) => {
    const authHeader = req.get('authorization') as string;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const token = authHeader.substring(7);
    const payload = jwt.verify(token);

    if (!payload) {
      res.status(401).json({ error: 'Invalid token' });
      return;
    }

    (req as any).user = payload;
    next();
  };
}

export class PasswordHasher {
  private algorithm: string = 'sha256';
  private iterations: number = 10000;
  private keyLength: number = 64;

  hash(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(
      password,
      salt,
      this.iterations,
      this.keyLength,
      this.algorithm
    ).toString('hex');
    return `${salt}:${hash}`;
  }

  verify(password: string, hashedPassword: string): boolean {
    const [salt, hash] = hashedPassword.split(':');
    const verifyHash = crypto.pbkdf2Sync(
      password,
      salt,
      this.iterations,
      this.keyLength,
      this.algorithm
    ).toString('hex');
    return hash === verifyHash;
  }
}

export function basicAuth(users: Record<string, string>): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    const authHeader = req.get('authorization') as string;

    if (!authHeader || !authHeader.startsWith('Basic ')) {
      res.status(401);
      res.header('WWW-Authenticate', 'Basic realm="Secure Area"');
      res.json({ error: 'Unauthorized' });
      return;
    }

    const credentials = Buffer.from(authHeader.substring(6), 'base64').toString('utf-8');
    const [username, password] = credentials.split(':');

    if (!users[username] || users[username] !== password) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    (req as any).user = { username };
    next();
  };
}

export function apiKey(validKeys: string[]): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    const key = req.get('x-api-key') as string || req.query.apiKey;

    if (!key || !validKeys.includes(key)) {
      res.status(401).json({ error: 'Invalid API key' });
      return;
    }

    next();
  };
}

export function authorize(roles: string[]): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    const user = (req as any).user;

    if (!user || !user.role || !roles.includes(user.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    next();
  };
}
