import { initAppI18n, translate } from '../i18n';

interface BootShellOptions {
  /** Product mark. */
  readonly mark: string;
  /** CSS text to inject once. */
  readonly styles?: string;
  /** Style tag dataset key. Default derived from mark. */
  readonly styleKey?: string;
  /** Optional boot overlay selector. Default `#boot`. */
  readonly bootSelector?: string;
  /** Optional boot message selector. Default `#boot-msg`. */
  readonly bootMessageSelector?: string;
}

/**
 * Boot chrome: i18n, style injection and boot overlay helpers.
 * The language is switched in the HUD's Settings panel.
 */
class BootShell {
  readonly #mark: string;
  readonly #styles: string | undefined;
  readonly #styleKey: string;
  readonly #bootSelector: string;
  readonly #bootMessageSelector: string;

  #disposed = false;

  public constructor(options: BootShellOptions) {
    this.#mark = options.mark;
    this.#styles = options.styles;
    this.#styleKey = options.styleKey ?? BootShell.styleKeyFor(options.mark);
    this.#bootSelector = options.bootSelector ?? '#boot';
    this.#bootMessageSelector = options.bootMessageSelector ?? '#boot-msg';
  }

  public get mark(): string {
    return this.#mark;
  }

  public get disposed(): boolean {
    return this.#disposed;
  }

  /** Wire chrome. Idempotent for styles; safe to call once per page. */
  public mount(): this {
    this.#assertAlive();
    initAppI18n();
    if (this.#styles !== undefined) {
      BootShell.injectStyles(this.#styles, this.#styleKey);
    }
    return this;
  }

  public setBootMessage(text: string): this {
    this.#assertAlive();
    const node = document.querySelector(this.#bootMessageSelector);
    if (node instanceof HTMLElement) {
      node.textContent = text;
    }
    return this;
  }

  public hideBoot(): this {
    this.#assertAlive();
    const boot = document.querySelector(this.#bootSelector);
    if (boot instanceof HTMLElement) {
      boot.classList.add('is-done');
    }
    return this;
  }

  public showBootError(error: unknown): this {
    this.#assertAlive();
    const node = document.querySelector(this.#bootMessageSelector);
    if (!(node instanceof HTMLElement)) {
      return this;
    }
    if (error instanceof Error) {
      node.textContent = error.message;
      return this;
    }
    node.textContent = translate('ui.failedStart');
    return this;
  }

  public dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
  }

  public static injectStyles(cssText: string, key: string): void {
    const attr = `data-${key}`;
    const existing = document.querySelector(`style[${attr}]`);
    if (existing !== null) {
      return;
    }
    const styleTag = document.createElement('style');
    styleTag.setAttribute(attr, 'ready');
    styleTag.textContent = cssText;
    document.head.append(styleTag);
  }

  public static styleKeyFor(mark: string): string {
    const dashed = mark
      .trim()
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-');
    let start = 0;
    let end = dashed.length;
    if (dashed.startsWith('-')) {
      start = 1;
    }
    if (dashed.endsWith('-') && end > start) {
      end -= 1;
    }
    return dashed.slice(start, end);
  }

  #assertAlive(): void {
    if (this.#disposed) {
      throw new Error('BootShell has been disposed');
    }
  }
}

export { BootShell };
export type { BootShellOptions };
