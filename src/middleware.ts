import { Request, Response } from './http';
import { Middleware, CorsOptions, CompressionOptions, RateLimitOptions } from './types';
import * as zlib from 'zlib';

export function logger(): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    const start = Date.now();
    const originalSend = res.send.bind(res);

    res.send = function(data: string | Buffer) {
      const duration = Date.now() - start;
      console.log(`${req.method} ${req.path} ${res['statusCode'] || 200} ${duration}ms`);
      originalSend(data);
    };

    next();
  };
}

export function cors(options: CorsOptions = {}): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    const origin = req.get('origin') as string;

    if (options.origin) {
      if (typeof options.origin === 'string') {
        res.header('Access-Control-Allow-Origin', options.origin);
      } else if (Array.isArray(options.origin)) {
        if (options.origin.includes(origin)) {
          res.header('Access-Control-Allow-Origin', origin);
        }
      } else if (typeof options.origin === 'function') {
        if (options.origin(origin)) {
          res.header('Access-Control-Allow-Origin', origin);
        }
      }
    } else {
      res.header('Access-Control-Allow-Origin', '*');
    }

    if (options.credentials) {
      res.header('Access-Control-Allow-Credentials', 'true');
    }

    if (options.methods) {
      res.header('Access-Control-Allow-Methods', options.methods.join(', '));
    }

    if (options.allowedHeaders) {
      res.header('Access-Control-Allow-Headers', options.allowedHeaders.join(', '));
    }

    if (options.exposedHeaders) {
      res.header('Access-Control-Expose-Headers', options.exposedHeaders.join(', '));
    }

    if (options.maxAge) {
      res.header('Access-Control-Max-Age', options.maxAge.toString());
    }

    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }

    next();
  };
}

export function compression(options: CompressionOptions = {}): Middleware {
  const threshold = options.threshold || 1024;
  const level = options.level || 6;

  return (req: Request, res: Response, next: () => void) => {
    const acceptEncoding = req.get('accept-encoding') as string || '';
    const originalSend = res.send.bind(res);

    res.send = function(data: string | Buffer) {
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);

      if (buffer.length < threshold) {
        originalSend(data);
        return;
      }

      if (acceptEncoding.includes('gzip')) {
        res.header('Content-Encoding', 'gzip');
        zlib.gzip(buffer, { level }, (err, compressed) => {
          if (err) {
            originalSend(data);
          } else {
            originalSend(compressed);
          }
        });
      } else if (acceptEncoding.includes('deflate')) {
        res.header('Content-Encoding', 'deflate');
        zlib.deflate(buffer, { level }, (err, compressed) => {
          if (err) {
            originalSend(data);
          } else {
            originalSend(compressed);
          }
        });
      } else {
        originalSend(data);
      }
    };

    next();
  };
}

export function rateLimit(options: RateLimitOptions = {}): Middleware {
  const windowMs = options.windowMs || 60000;
  const max = options.max || 100;
  const message = options.message || 'Too many requests';

  const requests = new Map<string, { count: number; resetTime: number }>();

  return (req: Request, res: Response, next: () => void) => {
    const ip = req.ip();
    const now = Date.now();
    const record = requests.get(ip);

    if (!record || now > record.resetTime) {
      requests.set(ip, { count: 1, resetTime: now + windowMs });
      next();
      return;
    }

    if (record.count >= max) {
      res.status(429).json({ error: message });
      return;
    }

    record.count++;
    next();
  };
}

export function staticFiles(root: string): Middleware {
  const fs = require('fs');
  const path = require('path');

  return (req: Request, res: Response, next: () => void) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    const filePath = path.join(root, req.path);

    fs.stat(filePath, (err: any, stats: any) => {
      if (err || !stats.isFile()) {
        next();
        return;
      }

      const ext = path.extname(filePath);
      const mimeTypes: Record<string, string> = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'application/javascript',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon',
      };

      res.type(mimeTypes[ext] || 'application/octet-stream');

      const stream = fs.createReadStream(filePath);
      stream.pipe(res['res']);
    });
  };
}

export function errorHandler(): Middleware {
  return async (req: Request, res: Response, next: () => void) => {
    try {
      await next();
    } catch (error: any) {
      console.error('Error:', error);
      if (!res.headersSent) {
        res.status(error.status || 500).json({
          error: error.message || 'Internal Server Error',
        });
      }
    }
  };
}

export function bodyParser(): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    next();
  };
}

export function helmet(): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('X-Frame-Options', 'DENY');
    res.header('X-XSS-Protection', '1; mode=block');
    res.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.header('Content-Security-Policy', "default-src 'self'");
    next();
  };
}

export function timeout(ms: number): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(408).json({ error: 'Request Timeout' });
      }
    }, ms);

    const originalSend = res.send.bind(res);
    res.send = function(data: string | Buffer) {
      clearTimeout(timer);
      originalSend(data);
    };

    next();
  };
}
