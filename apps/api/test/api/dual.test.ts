import { hash as nativeHash, verify as nativeVerify } from "@node-rs/argon2";
import { beforeEach, describe, expect, it } from "vitest";
import { dueNow, SCHEDULES } from "../../src/job-handlers.js";
import { hash as jsHash, verify as jsVerify } from "../../src/kernel/argon2-js.js";
import { PgKeyValue } from "../../src/kernel/pg-key-value.js";
import { MemKeyValue } from "../harness/fakes.js";
import { makeWorld, type World } from "../harness/world.js";

// What the Workers door swaps in has to behave exactly like what the Node door uses.

const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

describe("a password set on one door works on the other", () => {
  it("hashed on Workers, checked on Node, and the other way", async () => {
    expect(await nativeVerify(await jsHash("correct horse battery", OPTIONS), "correct horse battery")).toBe(true);
    expect(await jsVerify(await nativeHash("correct horse battery", OPTIONS), "correct horse battery")).toBe(true);
  });
  it("a wrong password or a broken hash is refused", async () => {
    expect(await jsVerify(await jsHash("correct horse battery", OPTIONS), "wrong one")).toBe(false);
    expect(await jsVerify("not a hash", "anything")).toBe(false);
  });
});

describe("codes and counters behave the same in Postgres as in the store the tests use", () => {
  let w: World;
  beforeEach(async () => {
    w = await makeWorld();
    await w.db.query("truncate kv_store");
  });
  const stores = () => [new PgKeyValue(w.db), new MemKeyValue()];

  it("a value can be read, replaced and deleted", async () => {
    for (const kv of stores()) {
      expect(await kv.get("a")).toBeNull();
      await kv.set("a", "1", 60);
      await kv.set("a", "2", 60);
      expect(await kv.get("a")).toBe("2");
      expect(await kv.ttl("a")).toBeGreaterThan(50);
      await kv.del("a");
      expect(await kv.get("a")).toBeNull();
      expect(await kv.ttl("a")).toBe(-2);
    }
  });
  it("counts up, and the window doesn't restart on each hit", async () => {
    for (const kv of stores()) {
      expect(await kv.hit("n", 60)).toBe(1);
      expect(await kv.hit("n", 60)).toBe(2);
      expect(await kv.ttl("n")).toBeLessThanOrEqual(60);
    }
  });
  it("twenty hits at once count to twenty: this is what stops password guessing", async () => {
    await w.warmPool();
    const kv = new PgKeyValue(w.db);
    const hits = await Promise.all(Array.from({ length: 20 }, () => kv.hit("race", 60)));
    expect(new Set(hits).size).toBe(20);
    expect(Math.max(...hits)).toBe(20);
  });
  it("an expired value is gone, and an expired counter starts again", async () => {
    const kv = new PgKeyValue(w.db);
    await kv.set("old", "x", 60);
    await kv.hit("count", 60);
    await w.db.query("update kv_store set expires_at=now()-interval '1 second'");
    expect(await kv.get("old")).toBeNull();
    expect(await kv.hit("count", 60)).toBe(1);
    await kv.purge();
    expect(await w.count("select count(*) as n from kv_store")).toBe(1);
  });
});

describe("the Workers schedule runs what the Node schedule runs", () => {
  const named = (name: string) => SCHEDULES.find((s) => s.name === name)!;
  it("fires in Lagos time, once a day, at the right minute", () => {
    const reminders = named("daily-reminders"); // 08:00 in Lagos is 07:00 UTC
    expect(dueNow(reminders, new Date("2026-11-05T07:00:00Z"))).toBe(true);
    expect(dueNow(reminders, new Date("2026-11-05T07:01:00Z"))).toBe(false);
    expect(dueNow(reminders, new Date("2026-11-05T08:00:00Z"))).toBe(false);
  });
  it("hourly and repeating jobs come round", () => {
    expect(dueNow(named("hourly-disputes"), new Date("2026-11-05T13:15:00Z"))).toBe(true);
    expect(dueNow(named("hourly-disputes"), new Date("2026-11-05T13:16:00Z"))).toBe(false);
    expect(dueNow(named("payout-sweep"), new Date("2026-11-05T13:20:00Z"))).toBe(true);
    expect(dueNow(named("payout-sweep"), new Date("2026-11-05T13:21:00Z"))).toBe(false);
    expect(dueNow(named("outbox-relay"), new Date("2026-11-05T13:21:00Z"))).toBe(true);
  });
  it("every schedule fires at least once a day", () => {
    for (const s of SCHEDULES) {
      const fired = Array.from({ length: 1440 }, (_, m) => new Date(Date.UTC(2026, 10, 5, 0, m))).some((at) =>
        dueNow(s, at),
      );
      expect(fired, s.name).toBe(true);
    }
  });
});
