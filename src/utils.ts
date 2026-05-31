import { Request, Response } from './http';

export class RequestLogger {
  private logs: Array<{
    method: string;
    path: string;
    status: number;
    duration: number;
    timestamp: Date;
  }> = [];

  log(req: Request, res: Response, duration: number): void {
    this.logs.push({
      method: req.method,
      path: req.path,
      status: (res as any).statusCode || 200,
      duration,
      timestamp: new Date(),
    });
  }

  getLogs() {
    return this.logs;
  }

  clear(): void {
    this.logs = [];
  }
}

export class MetricsCollector {
  private metrics: Map<string, number> = new Map();

  increment(key: string, value: number = 1): void {
    const current = this.metrics.get(key) || 0;
    this.metrics.set(key, current + value);
  }

  get(key: string): number {
    return this.metrics.get(key) || 0;
  }

  getAll(): Record<string, number> {
    const result: Record<string, number> = {};
    this.metrics.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }

  reset(): void {
    this.metrics.clear();
  }
}

export class HealthCheck {
  private checks: Map<string, () => Promise<boolean>> = new Map();

  register(name: string, check: () => Promise<boolean>): void {
    this.checks.set(name, check);
  }

  async run(): Promise<Record<string, boolean>> {
    const results: Record<string, boolean> = {};
    for (const [name, check] of this.checks) {
      try {
        results[name] = await check();
      } catch {
        results[name] = false;
      }
    }
    return results;
  }
}

export class CircuitBreaker {
  private failures: number = 0;
  private lastFailureTime: number = 0;
  private state: 'closed' | 'open' | 'half-open' = 'closed';

  constructor(
    private threshold: number = 5,
    private timeout: number = 60000
  ) {}

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      if (Date.now() - this.lastFailureTime > this.timeout) {
        this.state = 'half-open';
      } else {
        throw new Error('Circuit breaker is open');
      }
    }

    try {
      const result = await fn();
      if (this.state === 'half-open') {
        this.state = 'closed';
        this.failures = 0;
      }
      return result;
    } catch (error) {
      this.failures++;
      this.lastFailureTime = Date.now();
      if (this.failures >= this.threshold) {
        this.state = 'open';
      }
      throw error;
    }
  }
}

export class RequestCache {
  private cache: Map<string, { data: any; expires: number }> = new Map();

  set(key: string, data: any, ttl: number): void {
    this.cache.set(key, {
      data,
      expires: Date.now() + ttl,
    });
  }

  get(key: string): any | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expires) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  clear(): void {
    this.cache.clear();
  }
}

export class Throttle {
  private queue: Array<() => void> = [];
  private running: number = 0;

  constructor(private maxConcurrent: number = 10) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    while (this.running >= this.maxConcurrent) {
      await new Promise(resolve => this.queue.push(resolve as () => void));
    }

    this.running++;
    try {
      return await fn();
    } finally {
      this.running--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export class Retry {
  constructor(
    private maxAttempts: number = 3,
    private delay: number = 1000
  ) {}

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error as Error;
        if (attempt < this.maxAttempts - 1) {
          await new Promise(resolve => setTimeout(resolve, this.delay * Math.pow(2, attempt)));
        }
      }
    }
    throw lastError;
  }
}
