// Node 直跑引擎时的最小浏览器全局垫片（仅用于 verify 下的打包测试）
const g = globalThis as unknown as Record<string, unknown>;

function fakeNode(): any {
  const target: any = function () {
    return fake;
  };
  const fake: any = new Proxy(target, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === "then") return undefined; // 避免被误判为 thenable
      if (prop === "length") return 0;
      if (prop === "nodeType") return 1;
      return fake;
    },
    set() {
      return true;
    },
    apply() {
      return fake;
    },
    construct() {
      return fake;
    },
  });
  return fake;
}

if (!g.window) {
  const store = new Map<string, string>();
  g.window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    },
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (cb: any) => setTimeout(() => cb(Date.now()), 0),
  };
}
if (!g.document) {
  g.document = {
    createEvent: () => ({ timeStamp: 0, initEvent() {} }),
    createElement: () => ({
      tagName: "DIV",
      style: {},
      content: {},
      setAttribute() {},
      getAttribute: () => null,
      appendChild() {},
      addEventListener() {},
      removeChild() {},
      insertBefore() {},
    }),
    createTextNode: () => ({}),
    getElementsByClassName: () => [],
    getElementsByTagName: () => [],
    querySelector: () => null,
    querySelectorAll: () => [],
    documentElement: { style: {}, setAttribute() {} },
    head: { appendChild() {} },
    body: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };
}
if (!g.navigator) {
  g.navigator = { userAgent: "node-test", platform: "win32" };
}
export {};
