import { Request, Response } from './http';
import { Middleware } from './types';

export interface ValidationRule {
  field: string;
  type?: 'string' | 'number' | 'boolean' | 'email' | 'url' | 'array' | 'object';
  required?: boolean;
  min?: number;
  max?: number;
  pattern?: RegExp;
  custom?: (value: any) => boolean | string;
}

export interface ValidationError {
  field: string;
  message: string;
}

export class Validator {
  private rules: ValidationRule[];

  constructor(rules: ValidationRule[]) {
    this.rules = rules;
  }

  validate(data: any): ValidationError[] {
    const errors: ValidationError[] = [];

    for (const rule of this.rules) {
      const value = data[rule.field];

      if (rule.required && (value === undefined || value === null || value === '')) {
        errors.push({ field: rule.field, message: `${rule.field} is required` });
        continue;
      }

      if (value === undefined || value === null) continue;

      if (rule.type) {
        if (!this.validateType(value, rule.type)) {
          errors.push({ field: rule.field, message: `${rule.field} must be of type ${rule.type}` });
          continue;
        }
      }

      if (rule.min !== undefined) {
        if (typeof value === 'string' || Array.isArray(value)) {
          if (value.length < rule.min) {
            errors.push({ field: rule.field, message: `${rule.field} must have at least ${rule.min} characters` });
          }
        } else if (typeof value === 'number') {
          if (value < rule.min) {
            errors.push({ field: rule.field, message: `${rule.field} must be at least ${rule.min}` });
          }
        }
      }

      if (rule.max !== undefined) {
        if (typeof value === 'string' || Array.isArray(value)) {
          if (value.length > rule.max) {
            errors.push({ field: rule.field, message: `${rule.field} must have at most ${rule.max} characters` });
          }
        } else if (typeof value === 'number') {
          if (value > rule.max) {
            errors.push({ field: rule.field, message: `${rule.field} must be at most ${rule.max}` });
          }
        }
      }

      if (rule.pattern && typeof value === 'string') {
        if (!rule.pattern.test(value)) {
          errors.push({ field: rule.field, message: `${rule.field} format is invalid` });
        }
      }

      if (rule.custom) {
        const result = rule.custom(value);
        if (result !== true) {
          errors.push({ field: rule.field, message: typeof result === 'string' ? result : `${rule.field} is invalid` });
        }
      }
    }

    return errors;
  }

  private validateType(value: any, type: string): boolean {
    switch (type) {
      case 'string':
        return typeof value === 'string';
      case 'number':
        return typeof value === 'number' && !isNaN(value);
      case 'boolean':
        return typeof value === 'boolean';
      case 'email':
        return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      case 'url':
        try {
          new URL(value);
          return true;
        } catch {
          return false;
        }
      case 'array':
        return Array.isArray(value);
      case 'object':
        return typeof value === 'object' && value !== null && !Array.isArray(value);
      default:
        return true;
    }
  }
}

export function validate(rules: ValidationRule[]): Middleware {
  const validator = new Validator(rules);

  return (req: Request, res: Response, next: () => void) => {
    const errors = validator.validate(req.body);

    if (errors.length > 0) {
      res.status(400).json({ errors });
      return;
    }

    next();
  };
}

export class ErrorHandler {
  private handlers: Map<number, (error: any, req: Request, res: Response) => void> = new Map();

  on(statusCode: number, handler: (error: any, req: Request, res: Response) => void): this {
    this.handlers.set(statusCode, handler);
    return this;
  }

  handle(error: any, req: Request, res: Response): void {
    const statusCode = error.statusCode || error.status || 500;
    const handler = this.handlers.get(statusCode);

    if (handler) {
      handler(error, req, res);
    } else {
      res.status(statusCode).json({
        error: error.message || 'Internal Server Error',
        stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      });
    }
  }
}

export function asyncHandler(fn: (req: Request, res: Response) => Promise<void>): Middleware {
  return async (req: Request, res: Response, next: () => void) => {
    try {
      await fn(req, res);
      next();
    } catch (error) {
      next();
    }
  };
}

export class HttpError extends Error {
  public statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'HttpError';
  }
}

export function notFound(): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    res.status(404).json({ error: 'Not Found', path: req.path });
  };
}

export function serverError(): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    res.status(500).json({ error: 'Internal Server Error' });
  };
}
