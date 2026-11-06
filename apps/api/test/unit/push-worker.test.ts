import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// What the phone does when an alert arrives and when it is tapped, run for real with a stand-in for the browser.

const code = readFileSync(fileURLToPath(new URL("../../../web/public/sw.js", import.meta.url)), "utf8");

function worker(open: { url: string; focus: () => Promise<any>; navigate: (u: string) => Promise<any> }[] = []) {
  const handlers: Record<string, (e: any) => void> = {};
  const shown: { title: string; options: any }[] = [];
  const opened: string[] = [];
  const self = {
    addEventListener: (type: string, fn: (e: any) => void) => {
      handlers[type] = fn;
    },
    location: { origin: "https://ajo.test" },
    registration: {
      showNotification: async (title: string, options: unknown) => void shown.push({ title, options }),
    },
    clients: {
      claim: async () => {},
      matchAll: async () => open,
      openWindow: async (u: string) => void opened.push(u),
    },
  };
  vm.runInNewContext(code, { self, caches: {}, fetch: () => {}, URL, Response, Promise, console });
  const fire = async (type: string, event: any) => {
    let waited: Promise<unknown> = Promise.resolve();
    handlers[type]!({
      ...event,
      waitUntil: (p: Promise<unknown>) => {
        waited = p;
      },
    });
    await waited;
  };
  return { fire, shown, opened };
}
const pushed = (data: unknown) => ({ data: { json: () => data } });

describe("a phone alert", () => {
  it("shows the headline and the words, with Ajo's icon, and remembers where a tap goes", async () => {
    const w = worker();
    await w.fire("push", pushed({ title: "Bola Ade paid", body: "₦10,000 for Office circle.", url: "/circles/x" }));
    expect(w.shown).toHaveLength(1);
    expect(w.shown[0]!.title).toBe("Bola Ade paid");
    expect(w.shown[0]!.options.body).toBe("₦10,000 for Office circle.");
    expect(w.shown[0]!.options.icon).toBe("/icons/icon-192.png");
    expect(w.shown[0]!.options.badge).toBe("/icons/badge-96.png");
    expect(w.shown[0]!.options.data.url).toBe("/circles/x");
  });

  it("an unreadable message still says something happened: a phone must show every push it gets", async () => {
    const w = worker();
    await w.fire("push", {
      data: {
        json: () => {
          throw new Error("not JSON");
        },
      },
    });
    await w.fire("push", { data: null });
    expect(w.shown.map((s) => s.title)).toEqual(["Ajo", "Ajo"]);
  });

  const tapped = (url?: string) => {
    let closed = false;
    return {
      notification: {
        close: () => {
          closed = true;
        },
        data: { url },
      },
      wasClosed: () => closed,
    };
  };

  it("a tap opens Ajo at the right place when it's closed", async () => {
    const w = worker();
    const t = tapped("https://ajo.test/circles/x");
    await w.fire("notificationclick", t);
    expect(t.wasClosed()).toBe(true);
    expect(w.opened).toEqual(["https://ajo.test/circles/x"]);
  });

  it("a tap uses Ajo if it's already open", async () => {
    const went: string[] = [];
    const tab = {
      url: "https://ajo.test/",
      focus: async () => tab,
      navigate: async (u: string) => void went.push(u),
    };
    const w = worker([tab]);
    await w.fire("notificationclick", tapped("/payments"));
    expect(went).toEqual(["https://ajo.test/payments"]);
    expect(w.opened).toEqual([]);
  });

  it("a tap never leaves the site, whatever the message said", async () => {
    const w = worker();
    await w.fire("notificationclick", tapped("https://evil.test/phish"));
    expect(w.opened).toEqual(["https://ajo.test/"]);
  });
});
