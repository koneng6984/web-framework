import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { Request, Response } from './http';
import { Middleware } from './types';

export interface UploadOptions {
  destination?: string;
  maxFileSize?: number;
  allowedTypes?: string[];
  maxFiles?: number;
  preserveExtension?: boolean;
  generateFilename?: (originalName: string) => string;
}

export interface UploadedFile {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  destination: string;
  filename: string;
  path: string;
  size: number;
}

export class FileUploader {
  private options: UploadOptions;

  constructor(options: UploadOptions = {}) {
    this.options = {
      destination: options.destination || './uploads',
      maxFileSize: options.maxFileSize || 10485760,
      allowedTypes: options.allowedTypes,
      maxFiles: options.maxFiles || 10,
      preserveExtension: options.preserveExtension !== false,
      generateFilename: options.generateFilename || this.defaultFilenameGenerator.bind(this),
    };

    if (!fs.existsSync(this.options.destination!)) {
      fs.mkdirSync(this.options.destination!, { recursive: true });
    }
  }

  private defaultFilenameGenerator(originalName: string): string {
    const ext = this.options.preserveExtension ? path.extname(originalName) : '';
    const hash = crypto.randomBytes(16).toString('hex');
    return `${hash}${ext}`;
  }

  async parseMultipart(req: Request): Promise<UploadedFile[]> {
    return new Promise((resolve, reject) => {
      const contentType = req.headers['content-type'] || '';
      const boundary = this.extractBoundary(contentType);

      if (!boundary) {
        reject(new Error('Invalid multipart request'));
        return;
      }

      const files: UploadedFile[] = [];
      let buffer = Buffer.alloc(0);

      req.raw.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk]);
      });

      req.raw.on('end', () => {
        try {
          const parts = this.parseMultipartData(buffer, boundary);
          for (const part of parts) {
            if (part.filename) {
              const file = this.saveFile(part);
              files.push(file);
            }
          }
          resolve(files);
        } catch (error) {
          reject(error);
        }
      });

      req.raw.on('error', reject);
    });
  }

  private extractBoundary(contentType: string): string | null {
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
    return match ? match[1] || match[2] : null;
  }

  private parseMultipartData(buffer: Buffer, boundary: string): any[] {
    const parts: any[] = [];
    const delimiter = Buffer.from(`--${boundary}`);
    const endDelimiter = Buffer.from(`--${boundary}--`);

    let start = 0;
    while (true) {
      const delimiterIndex = buffer.indexOf(delimiter, start);
      if (delimiterIndex === -1) break;

      const nextDelimiterIndex = buffer.indexOf(delimiter, delimiterIndex + delimiter.length);
      if (nextDelimiterIndex === -1) break;

      const partBuffer = buffer.slice(delimiterIndex + delimiter.length, nextDelimiterIndex);
      const part = this.parsePart(partBuffer);
      if (part) parts.push(part);

      start = nextDelimiterIndex;
    }

    return parts;
  }

  private parsePart(buffer: Buffer): any | null {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd === -1) return null;

    const headerBuffer = buffer.slice(0, headerEnd);
    const bodyBuffer = buffer.slice(headerEnd + 4);

    const headers = headerBuffer.toString('utf-8');
    const dispositionMatch = headers.match(/Content-Disposition: form-data; name="([^"]+)"(?:; filename="([^"]+)")?/);
    const typeMatch = headers.match(/Content-Type: (.+)/);

    if (!dispositionMatch) return null;

    return {
      fieldname: dispositionMatch[1],
      filename: dispositionMatch[2],
      mimetype: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
      data: bodyBuffer.slice(0, bodyBuffer.length - 2),
    };
  }

  private saveFile(part: any): UploadedFile {
    if (this.options.allowedTypes && !this.options.allowedTypes.includes(part.mimetype)) {
      throw new Error(`File type ${part.mimetype} not allowed`);
    }

    if (part.data.length > this.options.maxFileSize!) {
      throw new Error(`File size exceeds maximum of ${this.options.maxFileSize} bytes`);
    }

    const filename = this.options.generateFilename!(part.filename);
    const filepath = path.join(this.options.destination!, filename);

    fs.writeFileSync(filepath, part.data);

    return {
      fieldname: part.fieldname,
      originalname: part.filename,
      encoding: '7bit',
      mimetype: part.mimetype,
      destination: this.options.destination!,
      filename,
      path: filepath,
      size: part.data.length,
    };
  }
}

export function upload(options?: UploadOptions): Middleware {
  const uploader = new FileUploader(options);

  return async (req: Request, res: Response, next: () => void) => {
    const contentType = req.headers['content-type'] || '';

    if (!contentType.includes('multipart/form-data')) {
      next();
      return;
    }

    try {
      const files = await uploader.parseMultipart(req);
      (req as any).files = files;
      next();
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  };
}

export class FileManager {
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  save(filename: string, data: Buffer): string {
    const filepath = path.join(this.basePath, filename);
    fs.writeFileSync(filepath, data);
    return filepath;
  }

  read(filename: string): Buffer {
    const filepath = path.join(this.basePath, filename);
    return fs.readFileSync(filepath);
  }

  delete(filename: string): void {
    const filepath = path.join(this.basePath, filename);
    fs.unlinkSync(filepath);
  }

  exists(filename: string): boolean {
    const filepath = path.join(this.basePath, filename);
    return fs.existsSync(filepath);
  }

  list(): string[] {
    return fs.readdirSync(this.basePath);
  }

  size(filename: string): number {
    const filepath = path.join(this.basePath, filename);
    const stats = fs.statSync(filepath);
    return stats.size;
  }
}

export function serveFile(filepath: string): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    if (!fs.existsSync(filepath)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const stat = fs.statSync(filepath);
    const ext = path.extname(filepath);
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.json': 'application/json',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.gif': 'image/gif',
      '.pdf': 'application/pdf',
      '.zip': 'application/zip',
    };

    res.type(mimeTypes[ext] || 'application/octet-stream');
    res.header('Content-Length', stat.size.toString());

    const stream = fs.createReadStream(filepath);
    stream.pipe((res as any).res);
  };
}

export function downloadFile(filepath: string, downloadName?: string): Middleware {
  return (req: Request, res: Response, next: () => void) => {
    if (!fs.existsSync(filepath)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }

    const filename = downloadName || path.basename(filepath);
    res.header('Content-Disposition', `attachment; filename="${filename}"`);

    const stream = fs.createReadStream(filepath);
    stream.pipe((res as any).res);
  };
}
