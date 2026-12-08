import {
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSHandle,
  type QuickJSWASMModule,
} from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-browser-release-sync';
import PRELUDE from './prelude.js?raw';

/**
 * Runs user scripts (Pre-test / Tests) inside a QuickJS WebAssembly sandbox.
 *
 * The script gets its own JS engine with no DOM, no Wails bindings, no localStorage and no
 * fetch/XHR/WebSocket. Everything it can do goes through the small `__host` bridge defined
 * here. CPU time, memory, stack size and the number of outgoing requests are limited.
 */

export interface SandboxHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

export interface SandboxHttpResponse {
  status: number;
  statusText?: string;
  headers: Record<string, string>;
  body: string;
  timeMs?: number;
  sizeBytes?: number;
}

export interface SandboxRunOptions {
  script: string;
  /** JSON-serializable data the prelude reads: mode, envVars, request or response. */
  input: Record<string, unknown>;
  timeoutMs: number;
  maxSendRequests: number;
  crypto: (op: string, a: string, b: string) => string;
  sendRequest?: (req: SandboxHttpRequest) => Promise<SandboxHttpResponse>;
}

export interface SandboxState {
  envVars: Array<{ id?: string; key: string; value: string; enabled?: boolean }>;
  hasUpdatedEnv: boolean;
  globals?: Record<string, string>;
  collectionVars?: Record<string, string>;
  nextRequest?: string | null;
  request?: { url: string; body: string; headers: Record<string, string> };
}

export interface SandboxRunResult {
  state: SandboxState | null;
  results: Array<{ name: string; passed: boolean; error?: string }>;
  logs: string[];
  error?: string;
}

export const SANDBOX_MEMORY_LIMIT_BYTES = 32 * 1024 * 1024;
export const SANDBOX_MAX_STACK_BYTES = 512 * 1024;
export const MAX_ACTIVE_TIMERS = 1000;

let modulePromise: Promise<QuickJSWASMModule> | null = null;

function getQuickJS(): Promise<QuickJSWASMModule> {
  if (!modulePromise) {
    modulePromise = newQuickJSWASMModuleFromVariant(variant).catch((err) => {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}

function errorMessage(vm: QuickJSContext, handle: QuickJSHandle): string {
  try {
    const dumped = vm.dump(handle);
    if (dumped && typeof dumped === 'object') {
      const name = dumped.name && dumped.name !== 'Error' ? `${dumped.name}: ` : '';
      return `${name}${dumped.message ?? JSON.stringify(dumped)}`;
    }
    return String(dumped);
  } catch {
    return 'Unknown script error';
  }
}

export async function runInSandbox(opts: SandboxRunOptions): Promise<SandboxRunResult> {
  const logs: string[] = [];
  const results: SandboxRunResult['results'] = [];
  let state: SandboxState | null = null;
  let error: string | undefined;

  const modulePromiseForRun = getQuickJS();
  const QuickJS = await modulePromiseForRun;
  // Set when the run ends abnormally (timeout, OOM, leaked handles). QuickJS may then abort
  // while freeing the runtime, which can leave the shared WASM module unusable, so it is
  // discarded and the next run loads a fresh one.
  let discardModule = false;
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(SANDBOX_MEMORY_LIMIT_BYTES);
  runtime.setMaxStackSize(SANDBOX_MAX_STACK_BYTES);
  const deadline = Date.now() + opts.timeoutMs;
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));
  const vm = runtime.newContext();

  const openDeferreds = new Set<QuickJSDeferredPromise>();
  let sendCount = 0;
  // Host-side timers backing setTimeout/setInterval inside the sandbox.
  const sleeps = new Map<number, { deferred: QuickJSDeferredPromise; timer: ReturnType<typeof setTimeout> }>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutMessage = `Script timed out after ${opts.timeoutMs} ms`;

  try {
    // ---------- host bridge ----------
    const host = vm.newObject();
    const define = (name: string, fn: (...args: QuickJSHandle[]) => QuickJSHandle | void) => {
      const f = vm.newFunction(name, fn);
      vm.setProp(host, name, f);
      f.dispose();
    };

    define('log', (text) => {
      logs.push(vm.getString(text));
    });
    // Host exceptions are converted into JS errors inside the sandbox by quickjs-emscripten.
    define('crypto', (op, a, b) => vm.newString(opts.crypto(vm.getString(op), vm.getString(a), vm.getString(b))));
    define('result', (name, passed, err) => {
      const item: { name: string; passed: boolean; error?: string } = {
        name: vm.getString(name),
        passed: Boolean(vm.dump(passed)),
      };
      const e = vm.getString(err);
      if (e) item.error = e;
      results.push(item);
    });
    define('state', (json) => {
      try {
        state = JSON.parse(vm.getString(json));
      } catch {
        // ignore malformed state
      }
    });
    const finishSleep = (id: number) => {
      const entry = sleeps.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      sleeps.delete(id);
      if (!vm.alive || !openDeferreds.has(entry.deferred)) return;
      entry.deferred.resolve();
      openDeferreds.delete(entry.deferred);
      entry.deferred.dispose();
      if (runtime.alive) runtime.executePendingJobs();
    };
    define('sleep', (idHandle, msHandle) => {
      const id = vm.getNumber(idHandle);
      const ms = Math.max(0, Math.min(vm.getNumber(msHandle) || 0, opts.timeoutMs));
      if (sleeps.size >= MAX_ACTIVE_TIMERS) {
        throw new Error(`Too many active timers (max ${MAX_ACTIVE_TIMERS})`);
      }
      const deferred = vm.newPromise();
      openDeferreds.add(deferred);
      sleeps.set(id, { deferred, timer: setTimeout(() => finishSleep(id), ms) });
      return deferred.handle;
    });
    // Cancelling resolves the sleep right away; the prelude then skips the callback.
    define('cancelSleep', (idHandle) => {
      finishSleep(vm.getNumber(idHandle));
    });
    define('sendRequest', (json) => {
      const deferred = vm.newPromise();
      openDeferreds.add(deferred);
      const settle = (fn: () => void) => {
        if (!vm.alive || !openDeferreds.has(deferred)) return;
        fn();
        openDeferreds.delete(deferred);
        deferred.dispose();
        if (runtime.alive) runtime.executePendingJobs();
      };
      const reject = (message: string) =>
        settle(() => {
          const errHandle = vm.newError(message);
          deferred.reject(errHandle);
          errHandle.dispose();
        });

      let req: SandboxHttpRequest;
      try {
        req = JSON.parse(vm.getString(json));
      } catch {
        queueMicrotask(() => reject('Invalid request'));
        return deferred.handle;
      }
      if (!opts.sendRequest) {
        queueMicrotask(() => reject('ka.sendRequest is not available in this context'));
        return deferred.handle;
      }
      sendCount += 1;
      if (sendCount > opts.maxSendRequests) {
        queueMicrotask(() => reject(`ka.sendRequest limit reached (${opts.maxSendRequests} per script)`));
        return deferred.handle;
      }
      logs.push(`[sendRequest] ${req.method} ${req.url}`);
      opts.sendRequest(req).then(
        (res) => {
          logs.push(`[sendRequest] ${req.method} ${req.url} -> ${res.status}`);
          settle(() => {
            const payload = vm.newString(
              JSON.stringify({
                status: res.status,
                statusText: res.statusText || '',
                headers: res.headers || {},
                body: res.body || '',
                timeMs: res.timeMs || 0,
                sizeBytes: res.sizeBytes || 0,
              })
            );
            deferred.resolve(payload);
            payload.dispose();
          });
        },
        (err) => reject(err?.message || String(err))
      );
      return deferred.handle;
    });
    vm.setProp(vm.global, '__host', host);
    host.dispose();

    const inputHandle = vm.newString(JSON.stringify(opts.input));
    vm.setProp(vm.global, '__input', inputHandle);
    inputHandle.dispose();

    // ---------- prelude ----------
    const preludeResult = vm.evalCode(PRELUDE, 'ka-prelude.js');
    if (preludeResult.error) {
      const msg = errorMessage(vm, preludeResult.error);
      preludeResult.error.dispose();
      throw new Error(`Sandbox init failed: ${msg}`);
    }
    preludeResult.value.dispose();

    // ---------- user script ----------
    const wrapped = `__run(async function (ka, CryptoJS, console, atob, btoa) {\n${opts.script}\n});`;
    const evalResult = vm.evalCode(wrapped, 'script.js');
    if (evalResult.error) {
      error = errorMessage(vm, evalResult.error);
      evalResult.error.dispose();
    } else {
      const promiseHandle = evalResult.value;
      const settled = vm.resolvePromise(promiseHandle);
      promiseHandle.dispose();
      runtime.executePendingJobs();

      const remaining = Math.max(0, deadline - Date.now());
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), remaining);
      });
      const outcome = await Promise.race([settled, timeout]);
      if (outcome === 'timeout') {
        error = timeoutMessage;
      } else if (outcome.error) {
        error = errorMessage(vm, outcome.error);
        outcome.error.dispose();
      } else {
        outcome.value.dispose();
      }
    }
  } catch (err: any) {
    error = err?.message || String(err);
  } finally {
    if (timer) clearTimeout(timer);
    for (const entry of sleeps.values()) clearTimeout(entry.timer);
    sleeps.clear();
    if (error && (error === timeoutMessage || /interrupted/i.test(error))) {
      discardModule = true;
      if (Date.now() >= deadline) error = timeoutMessage;
    }
    if (error && /out of memory|memory limit/i.test(error)) {
      discardModule = true;
      error = `Script exceeded the ${SANDBOX_MEMORY_LIMIT_BYTES / (1024 * 1024)} MB memory limit`;
    }
    for (const d of openDeferreds) {
      try {
        d.dispose();
      } catch {
        // ignore
      }
    }
    openDeferreds.clear();
    if (!discardModule) {
      try {
        vm.dispose();
        runtime.dispose();
      } catch {
        discardModule = true;
      }
    }
    if (discardModule && modulePromise === modulePromiseForRun) {
      // Drop the whole module (and its memory) instead of freeing a possibly broken runtime.
      modulePromise = null;
    }
  }

  return { state, results, logs, error };
}
