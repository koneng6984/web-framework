export interface TemplateOptions {
  cache?: boolean;
  escape?: boolean;
}

export class Template {
  private source: string;
  private compiled: Function | null = null;
  private options: TemplateOptions;

  constructor(source: string, options: TemplateOptions = {}) {
    this.source = source;
    this.options = {
      cache: options.cache !== false,
      escape: options.escape !== false,
    };
  }

  render(data: Record<string, any>): string {
    if (this.options.cache && this.compiled) {
      return this.compiled(data);
    }

    this.compiled = this.compile();
    return this.compiled(data);
  }

  private compile(): Function {
    let code = 'let __output = "";\n';
    let cursor = 0;

    const regex = /\{\{(.*?)\}\}|\{%(.*?)%\}|\{#(.*?)#\}/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(this.source)) !== null) {
      const text = this.source.slice(cursor, match.index);
      if (text) {
        code += `__output += ${JSON.stringify(text)};\n`;
      }

      if (match[1]) {
        const expr = match[1].trim();
        if (this.options.escape) {
          code += `__output += __escape(${expr});\n`;
        } else {
          code += `__output += ${expr};\n`;
        }
      } else if (match[2]) {
        code += `${match[2].trim()}\n`;
      }

      cursor = match.index + match[0].length;
    }

    const remaining = this.source.slice(cursor);
    if (remaining) {
      code += `__output += ${JSON.stringify(remaining)};\n`;
    }

    code += 'return __output;';

    const fn = new Function('data', '__escape', `
      with (data) {
        ${code}
      }
    `);

    return (data: Record<string, any>) => fn(data, this.escape);
  }

  private escape(str: any): string {
    if (str == null) return '';
    const s = String(str);
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}

export class TemplateEngine {
  private templates: Map<string, Template> = new Map();
  private options: TemplateOptions;
  private viewsPath: string;

  constructor(viewsPath: string = './views', options: TemplateOptions = {}) {
    this.viewsPath = viewsPath;
    this.options = options;
  }

  render(name: string, data: Record<string, any>): string {
    let template = this.templates.get(name);

    if (!template || !this.options.cache) {
      const source = this.loadTemplate(name);
      template = new Template(source, this.options);
      if (this.options.cache) {
        this.templates.set(name, template);
      }
    }

    return template.render(data);
  }

  private loadTemplate(name: string): string {
    const fs = require('fs');
    const path = require('path');
    const filePath = path.join(this.viewsPath, `${name}.html`);
    return fs.readFileSync(filePath, 'utf-8');
  }

  registerHelper(name: string, fn: Function): void {
    (this as any)[name] = fn;
  }

  clearCache(): void {
    this.templates.clear();
  }
}

export class LayoutEngine extends TemplateEngine {
  private layouts: Map<string, string> = new Map();

  renderWithLayout(name: string, layout: string, data: Record<string, any>): string {
    const content = this.render(name, data);
    return this.render(layout, { ...data, content });
  }

  setLayout(name: string, layout: string): void {
    this.layouts.set(name, layout);
  }
}

export function partial(engine: TemplateEngine, name: string, data: Record<string, any>): string {
  return engine.render(name, data);
}

export function include(engine: TemplateEngine, name: string): string {
  return engine.render(name, {});
}

export class ComponentRegistry {
  private components: Map<string, (props: any) => string> = new Map();

  register(name: string, component: (props: any) => string): void {
    this.components.set(name, component);
  }

  render(name: string, props: any): string {
    const component = this.components.get(name);
    if (!component) {
      throw new Error(`Component ${name} not found`);
    }
    return component(props);
  }

  has(name: string): boolean {
    return this.components.has(name);
  }
}

export function createEngine(viewsPath?: string, options?: TemplateOptions): TemplateEngine {
  return new TemplateEngine(viewsPath, options);
}

export function createLayoutEngine(viewsPath?: string, options?: TemplateOptions): LayoutEngine {
  return new LayoutEngine(viewsPath, options);
}
