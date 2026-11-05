import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";

// The web app's offline worker, run for real with a stand-in for the browser's network and cache.
// It holds a member's money details on their phone, so what it keeps, and when it forgets, is proven here.

type Handler = (event: any) => void;
const code = readFileSync(fileURLToPath(new URL("../../../web/public/sw.js", import.meta.url)), "utf8");

function worker(network: (url: string) => Promise<Response>) {
  const handlers: Record<string, Handler> = {};
  const stores = new Map<string, Map<string, Response>>();
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (r: { url: string }, res: Response) => void store.set(r.url, res),
        addAll: async () => {},
      };
    },
    delete: async (name: string) => stores.delete(name),
    keys: async () => [...stores.keys()],
    match: async (r: { url: string } | string) => {
      const url = typeof r === "string" ? r : r.url;
      for (const s of stores.values()) if (s.has(url)) return s.get(url)!.clone();
      return undefined;
    },
  };
  const self = {
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn;
    },
    location: { origin: "https://ajo.test" },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(code, { self, caches, fetch: (r: { url: string }) => network(r.url), URL, Response, Promise });

  /** What the page gets for this request. Null means the worker stayed out of it, so the browser goes to the network. */
  const get = async (path: string, method = "GET", mode = "cors") => {
    let answer: Promise<Response> | null = null;
    handlers.fetch!({
      request: { method, mode, url: `https://ajo.test${path}` },
      respondWith: (p: Promise<Response>) => {
        answer = p;
      },
    });
    return answer ? await (answer as Promise<Response>) : null;
  };
  const message = async (data: string) => {
    const waits: Promise<unknown>[] = [];
    handlers.message!({ data, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  return { get, message, stores };
}

const HOME = "/api/v1/me/home";
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

describe("the offline copy", () => {
  let online: boolean;
  let w: ReturnType<typeof worker>;
  let answer: () => Response;
  beforeEach(() => {
    online = true;
    answer = () => json({ saved: 100 });
    w = worker(async () => {
      if (!online) throw new TypeError("offline");
      return answer();
    });
  });

  it("with no network, your last page comes back as it was", async () => {
    await w.get(HOME);
    online = false;
    const res = await w.get(HOME);
    expect(await res!.json()).toEqual({ saved: 100 });
  });
  it("with a network, the fresh answer wins", async () => {
    await w.get(HOME);
    answer = () => json({ saved: 200 });
    expect(await (await w.get(HOME))!.json()).toEqual({ saved: 200 });
  });
  it("signing out wipes it, so the next person on a shared phone sees nothing", async () => {
    await w.get(HOME);
    await w.message("clear-data");
    online = false;
    expect((await w.get(HOME))!.type).toBe("error");
  });
  it("a session that has ended wipes it too", async () => {
    await w.get(HOME);
    answer = () => json({ code: "UNAUTHENTICATED" }, 401);
    await w.get(HOME);
    online = false;
    expect((await w.get(HOME))!.type).toBe("error");
  });
  it("an error page never replaces a good copy", async () => {
    await w.get(HOME);
    answer = () => json({ code: "INTERNAL" }, 500);
    await w.get(HOME);
    online = false;
    expect(await (await w.get(HOME))!.json()).toEqual({ saved: 100 });
  });
  it("money can't move through it: nothing but a plain read is touched", async () => {
    for (const method of ["POST", "PUT", "DELETE"]) {
      expect(await w.get("/api/v1/cycles/x/contributions", method)).toBeNull();
    }
  });
  it("it keeps only what a member needs to read: never a photo, a receipt, a message or a payment", async () => {
    for (const path of [
      "/api/v1/photos/u1",
      "/api/v1/payments/ajo_1/receipt",
      "/api/v1/circles/c1/messages",
      "/api/v1/circles/c1/disputes",
      "/api/v1/users/me/export",
      "/api/v1/admin/overview",
    ]) {
      expect(await w.get(path)).toBeNull();
    }
    expect(w.stores.get("ajo-data")).toBeUndefined();
  });
  it("the app itself still opens offline", async () => {
    await w.get("/assets/index-abc.js");
    online = false;
    expect((await w.get("/assets/index-abc.js"))!.ok).toBe(true);
    expect(await w.get("/circles/c1", "GET", "navigate")).toBeTruthy();
  });
});
