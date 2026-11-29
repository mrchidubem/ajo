import { beforeEach, describe, expect, it } from "vitest";
import { AGREED, type World, daysFromNow, makeWorld } from "../harness/world.js";

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

type C = InstanceType<World["Client"]>;
const create = (owner: C, startsOn = daysFromNow(3)) =>
  owner.req("POST", "/api/v1/circles", {
    name: "Lekki circle",
    contributionMinor: 1_000_000,
    frequency: "monthly",
    maxMembers: 4,
    startsOn,
    holdbackPct: 0,
  });
const invite = async (owner: C, id: string) =>
  (await owner.req("POST", `/api/v1/circles/${id}/invites`)).json.token as string;
const listed = async (m: C) =>
  ((await m.req("GET", "/api/v1/circles")).json.circles as { id: string }[]).map((c) => c.id);

describe("cancelling a circle that hasn't started", () => {
  it("the owner cancels; it leaves every list, everyone who joined is told, and its invite stops working", async () => {
    const owner = await new w.Client().signUp("Ada");
    const id = (await create(owner)).json.id as string;
    const token = await invite(owner, id);
    const b = await new w.Client().signUp("Bola");
    await b.req("POST", `/api/v1/invites/${token}/accept`, AGREED);
    expect((await b.req("POST", `/api/v1/circles/${id}/cancel`)).json.code).toBe("NOT_OWNER");
    expect((await owner.req("POST", `/api/v1/circles/${id}/cancel`)).status).toBe(200);
    expect(await listed(owner)).not.toContain(id);
    expect(await listed(b)).not.toContain(id);
    const d = (await owner.req("GET", `/api/v1/circles/${id}`)).json;
    expect(d.circle.status).toBe("cancelled");
    expect(d.circle.cancelled.reason).toBe("owner");
    await w.drain();
    expect(w.email.to(b.email).some((m) => m.subject.includes("was cancelled"))).toBe(true);
    expect(w.email.to(owner.email).some((m) => m.subject.includes("was cancelled"))).toBe(false);
    const late = await new w.Client().signUp("Chi");
    expect((await late.req("POST", `/api/v1/invites/${token}/accept`, AGREED)).json.code).toBe("CIRCLE_CANCELLED");
    expect((await b.req("POST", `/api/v1/circles/${id}/wall`, { body: "hello?" })).status).toBe(404);
    // asking twice changes nothing
    expect((await owner.req("POST", `/api/v1/circles/${id}/cancel`)).status).toBe(200);
  });

  it("a circle that has started can't be cancelled", async () => {
    const { owner, circleId } = await w.runningCircle(2);
    expect((await owner.req("POST", `/api/v1/circles/${circleId}/cancel`)).json.code).toBe("ALREADY_STARTED");
  });
});

describe("no clutter", () => {
  it("nobody owns more than 5 unstarted circles; cancelling one makes room", async () => {
    const owner = await new w.Client().signUp("Ada");
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await create(owner)).json.id as string);
    expect((await create(owner)).json.code).toBe("TOO_MANY_UNSTARTED");
    await owner.req("POST", `/api/v1/circles/${ids[0]}/cancel`);
    expect((await create(owner)).status).toBe(201);
  });

  it("7 days past its start date the owner is reminded once; at 30 days Ajo closes it and tells everyone", async () => {
    const owner = await new w.Client().signUp("Ada");
    const id = (await create(owner)).json.id as string;
    const b = await new w.Client().signUp("Bola");
    await b.req("POST", `/api/v1/invites/${await invite(owner, id)}/accept`, AGREED);
    await w.db.query("update circles set starts_on=$2 where id=$1", [id, daysFromNow(-8)]);
    expect(await w.k.circles.tidyUnstarted(daysFromNow(0))).toBe(0);
    await w.k.circles.tidyUnstarted(daysFromNow(0));
    await w.drain();
    expect(w.email.to(owner.email).filter((m) => m.subject.includes("hasn't started")).length).toBe(1);
    expect(await listed(owner)).toContain(id);
    await w.db.query("update circles set starts_on=$2 where id=$1", [id, daysFromNow(-31)]);
    expect(await w.k.circles.tidyUnstarted(daysFromNow(0))).toBe(1);
    await w.drain();
    expect(await listed(owner)).not.toContain(id);
    const d = (await owner.req("GET", `/api/v1/circles/${id}`)).json;
    expect(d.circle.cancelled.reason).toBe("expired");
    for (const p of [owner, b]) expect(w.email.to(p.email).some((m) => m.subject.includes("was cancelled"))).toBe(true);
  });
});
