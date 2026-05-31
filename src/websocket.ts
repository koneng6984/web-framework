import * as http from 'http';
import * as crypto from 'crypto';
import { Request, Response } from './http';

export interface WebSocketFrame {
  fin: boolean;
  opcode: number;
  masked: boolean;
  payload: Buffer;
}

export class WebSocket {
  private socket: any;
  private key: string;
  public readyState: number = 0;

  constructor(socket: any, key: string) {
    this.socket = socket;
    this.key = key;
  }

  send(data: string | Buffer): void {
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const frame = this.createFrame(1, payload);
    this.socket.write(frame);
  }

  close(code: number = 1000, reason: string = ''): void {
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2);
    const frame = this.createFrame(8, payload);
    this.socket.write(frame);
    this.socket.end();
  }

  ping(data?: string): void {
    const payload = data ? Buffer.from(data) : Buffer.alloc(0);
    const frame = this.createFrame(9, payload);
    this.socket.write(frame);
  }

  pong(data?: string): void {
    const payload = data ? Buffer.from(data) : Buffer.alloc(0);
    const frame = this.createFrame(10, payload);
    this.socket.write(frame);
  }

  private createFrame(opcode: number, payload: Buffer): Buffer {
    const length = payload.length;
    let frame: Buffer;
    let offset = 2;

    if (length < 126) {
      frame = Buffer.alloc(2 + length);
      frame[1] = length;
    } else if (length < 65536) {
      frame = Buffer.alloc(4 + length);
      frame[1] = 126;
      frame.writeUInt16BE(length, 2);
      offset = 4;
    } else {
      frame = Buffer.alloc(10 + length);
      frame[1] = 127;
      frame.writeUInt32BE(0, 2);
      frame.writeUInt32BE(length, 6);
      offset = 10;
    }

    frame[0] = 0x80 | opcode;
    payload.copy(frame, offset);

    return frame;
  }

  private parseFrame(buffer: Buffer): WebSocketFrame | null {
    if (buffer.length < 2) return null;

    const fin = (buffer[0] & 0x80) === 0x80;
    const opcode = buffer[0] & 0x0f;
    const masked = (buffer[1] & 0x80) === 0x80;
    let length = buffer[1] & 0x7f;
    let offset = 2;

    if (length === 126) {
      if (buffer.length < 4) return null;
      length = buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (buffer.length < 10) return null;
      length = buffer.readUInt32BE(6);
      offset = 10;
    }

    if (masked) {
      if (buffer.length < offset + 4 + length) return null;
      const mask = buffer.slice(offset, offset + 4);
      offset += 4;
      const payload = buffer.slice(offset, offset + length);
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i % 4];
      }
      return { fin, opcode, masked, payload };
    } else {
      if (buffer.length < offset + length) return null;
      const payload = buffer.slice(offset, offset + length);
      return { fin, opcode, masked, payload };
    }
  }
}

export class WebSocketServer {
  private connections: Set<WebSocket> = new Set();
  private handlers: Map<string, (ws: WebSocket, data: any) => void> = new Map();

  handleUpgrade(req: Request, res: Response): void {
    const key = req.get('sec-websocket-key') as string;
    const version = req.get('sec-websocket-version');

    if (!key || version !== '13') {
      res.status(400).send('Bad Request');
      return;
    }

    const acceptKey = this.generateAcceptKey(key);

    res.status(101);
    res.header('Upgrade', 'websocket');
    res.header('Connection', 'Upgrade');
    res.header('Sec-WebSocket-Accept', acceptKey);
    res.send('');

    const ws = new WebSocket(req.raw.socket, key);
    ws.readyState = 1;
    this.connections.add(ws);

    this.emit('connection', ws);

    req.raw.socket.on('data', (buffer: Buffer) => {
      this.handleData(ws, buffer);
    });

    req.raw.socket.on('close', () => {
      this.connections.delete(ws);
      this.emit('close', ws);
    });

    req.raw.socket.on('error', (error: Error) => {
      this.emit('error', ws, error);
    });
  }

  private handleData(ws: WebSocket, buffer: Buffer): void {
    const frame = (ws as any).parseFrame(buffer);
    if (!frame) return;

    switch (frame.opcode) {
      case 1:
        this.emit('message', ws, frame.payload.toString());
        break;
      case 2:
        this.emit('message', ws, frame.payload);
        break;
      case 8:
        ws.close();
        break;
      case 9:
        ws.pong();
        break;
      case 10:
        break;
    }
  }

  on(event: string, handler: (ws: WebSocket, data?: any) => void): void {
    this.handlers.set(event, handler);
  }

  private emit(event: string, ws: WebSocket, data?: any): void {
    const handler = this.handlers.get(event);
    if (handler) {
      handler(ws, data);
    }
  }

  broadcast(data: string | Buffer): void {
    for (const ws of this.connections) {
      ws.send(data);
    }
  }

  private generateAcceptKey(key: string): string {
    const magic = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
    const hash = crypto.createHash('sha1');
    hash.update(key + magic);
    return hash.digest('base64');
  }

  close(): void {
    for (const ws of this.connections) {
      ws.close();
    }
    this.connections.clear();
  }
}

export function websocket(): WebSocketServer {
  return new WebSocketServer();
}
