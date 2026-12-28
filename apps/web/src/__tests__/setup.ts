/**
 * Test Setup for t3x-webui
 *
 * Fills in the browser features that jsdom does not provide.
 */

// React 19 requires this flag to be set before any React test utilities run,
// otherwise act(...) wrapping is silently skipped and state updates aren't
// deterministically awaited. Required by @testing-library/react v16 + React 19.
// See: https://react.dev/blog/2024/04/25/react-19-upgrade-guide#testing-updates
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    disconnect(): void {}

    observe(): void {}

    unobserve(): void {}
  };
}

if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: () => undefined,
    writable: true,
  });
}

function installMemoryLocalStorage(): void {
  const currentStorage = globalThis.localStorage as Storage | undefined;
  if (
    currentStorage &&
    typeof currentStorage.getItem === 'function' &&
    typeof currentStorage.setItem === 'function' &&
    typeof currentStorage.removeItem === 'function' &&
    typeof currentStorage.clear === 'function' &&
    typeof currentStorage.key === 'function'
  ) {
    return;
  }

  const store = new Map<string, string>();
  const memoryStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
  };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: memoryStorage,
  });

  if (typeof window !== 'undefined' && window.localStorage !== memoryStorage) {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: memoryStorage,
    });
  }
}

installMemoryLocalStorage();

export {};
