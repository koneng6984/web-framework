import { Request, Response } from './http';

export type Handler = (req: Request, res: Response) => void | Promise<void>;
export type Middleware = (req: Request, res: Response, next: () => void) => void | Promise<void>;
export type RouteHandler = Handler | Middleware;

export interface RouteMatch {
  handler: RouteHandler;
  params: Record<string, string>;
}

export interface ParsedRoute {
  pattern: RegExp;
  keys: string[];
  handler: RouteHandler;
}

export interface ApplicationConfig {
  port?: number;
  host?: string;
  trustProxy?: boolean;
  maxBodySize?: number;
}

export interface CorsOptions {
  origin?: string | string[] | ((origin: string) => boolean);
  methods?: string[];
  allowedHeaders?: string[];
  exposedHeaders?: string[];
  credentials?: boolean;
  maxAge?: number;
}

export interface CompressionOptions {
  threshold?: number;
  level?: number;
}

export interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  message?: string;
}
