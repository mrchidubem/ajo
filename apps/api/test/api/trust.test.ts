import { beforeEach, describe, expect, it } from "vitest";
import { useLivePass } from "../../src/kernel/live.js";
import { AGREED, type World, daysFromNow, makeWorld } from "../harness/world.js";

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

type C = InstanceType<World["Client"]>;

async function forming(owner: C, rules: object = {}, maxMembers = 4) {
  const c = await owner.req("POST", "/api/v1/circles", {
    name: "Lekki circle",
    contributionMinor: 1_000_000,
    frequency: "monthly",
    maxMembers,
    startsOn: daysFromNow(3),
    holdbackPct: 0,
    ...rules,
  });
  const id = c.json.id as string;
  const token = (await owner.req("POST", `/api/v1/circles/${id}/invites`)).json.token as string;
  return { id, token };
}
const join = (m: C, token: string) => m.req("POST", `/api/v1/invites/${token}/accept`, AGREED);
const turns = async (m: C, id: string) =>
  ((await m.req("GET", `/api/v1/circles/${id}`)).json.members as { name: string; position: number }[]).map((x) => [
    x.name,
    x.position,
  ]);
/** A checked identity and autopay from a saved method: what an early turn asks for. */
const makeReady = async (m: C, circleId: string) => {
  await w.db.query(
    "update users set identity_status='verified',card_auth_enc='sealed',card_label='VISA 4081' where id=$1",
    [m.id],
  );
  await w.db.query("update memberships set autopay=true where circle_id=$1 and user_id=$2", [circleId, m.id]);
};

describe("turns are earned by trust", () => {
  it("someone new starts at the back of the circle", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner);
    const b = await new w.Client().signUp("Bola");
    const c = await new w.Client().signUp("Chi");
    await join(b, token);
    await join(c, token);
    expect(await turns(owner, id)).toEqual([
      ["Ada", 1],
      ["Chi", 3],
      ["Bola", 4],
    ]);
  });

  it("with the rule on, the circle can't start until every early turn is held by someone ready", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner, { earlyTurnCheck: true });
    const people = [owner];
    for (const name of ["Bola", "Chi", "Dayo"]) {
      const m = await new w.Client().signUp(name);
      await join(m, token);
      people.push(m);
    }
    await owner.req("PUT", `/api/v1/circles/${id}/order`, { userIds: people.map((p) => p.id) });
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).json.code).toBe("EARLY_TURN_TRUST");
    // turns 1 and 2 of 4 are the early ones
    await makeReady(people[0]!, id);
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).json.code).toBe("EARLY_TURN_TRUST");
    await makeReady(people[1]!, id);
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).status).toBe(200);
  });

  it("without the rule, nothing changes", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner);
    await join(await new w.Client().signUp("Bola"), token);
    expect((await owner.req("GET", `/api/v1/circles/${id}`)).json.circle.earlyTurnCheck).toBe(false);
    expect((await owner.req("POST", `/api/v1/circles/${id}/start`)).status).toBe(200);
  });

  it("only the owner sets the rule, and only before the start", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner);
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    expect((await b.req("PUT", `/api/v1/circles/${id}/early-turns`, { on: true })).json.code).toBe("NOT_OWNER");
    expect((await owner.req("PUT", `/api/v1/circles/${id}/early-turns`, { on: true })).status).toBe(200);
    expect((await owner.req("GET", `/api/v1/circles/${id}`)).json.circle.earlyTurnCheck).toBe(true);
    await owner.req("PUT", `/api/v1/circles/${id}/early-turns`, { on: false });
    await owner.req("POST", `/api/v1/circles/${id}/start`);
    expect((await owner.req("PUT", `/api/v1/circles/${id}/early-turns`, { on: true })).json.code).toBe(
      "ALREADY_STARTED",
    );
  });

  it("where members choose, an early turn needs them to be ready; a later one doesn't", async () => {
    const owner = await new w.Client().signUp("Ada");
    const { id, token } = await forming(owner, { turnMode: "choose", earlyTurnCheck: true });
    const b = await new w.Client().signUp("Bola");
    await join(b, token);
    const pick = (position: number) => b.req("POST", `/api/v1/circles/${id}/turn`, { position });
    expect((await pick(2)).json.code).toBe("EARLY_TURN_TRUST");
    expect((await pick(3)).status).toBe(200);
    await makeReady(b, id);
    expect((await pick(2)).status).toBe(200);
  });

  it("a swap can't move someone who isn't ready into an early turn", async () => {
    const { members, circleId } = await w.runningCircle(4);
    await w.db.query("update circles set early_turn_check=true where id=$1", [circleId]);
    const [, second, , last] = members;
    const ask = await last!.req("POST", `/api/v1/circles/${circleId}/swaps`, { toUserId: second!.id });
    expect(ask.status).toBe(201);
    const id = (await second!.req("GET", `/api/v1/circles/${circleId}/turns`)).json.swaps[0].id as string;
    expect((await second!.req("POST", `/api/v1/swaps/${id}/decide`, { yes: true })).json.code).toBe("EARLY_TURN_TRUST");
  });
});

describe("trust shown, with consent", () => {
  it("members see who is checked and on autopay; a record only when its owner shares it", async () => {
    const { members, circleId, owner } = await w.runningCircle(2);
    await w.db.query("update users set identity_status='verified' where id=$1", [members[1]!.id]);
    const look = async () =>
      (
        (await owner.req("GET", `/api/v1/circles/${circleId}`)).json.members as {
          userId: string;
          verified: boolean;
          autopay: boolean;
          record: { onTime: number; late: number; missed: number } | null;
        }[]
      ).find((m) => m.userId === members[1]!.id)!;
    expect(await look()).toMatchObject({ verified: true, autopay: false, record: null });
    // agreeing that the order may use your record doesn't show it
    await members[1]!.req("PUT", `/api/v1/circles/${circleId}/share-record`, { on: true });
    expect((await look()).record).toBeNull();
    await members[1]!.req("PUT", `/api/v1/circles/${circleId}/show-record`, { on: true });
    expect((await look()).record).toEqual({ onTime: 0, late: 0, missed: 0 });
    await members[1]!.req("PUT", `/api/v1/circles/${circleId}/show-record`, { on: false });
    expect((await look()).record).toBeNull();
  });
});

describe("payment options and reminders", () => {
  it("a reminder also goes out on the due day itself", async () => {
    const { members, cycleId } = await w.runningCircle(2);
    await w.db.query("update cycles set due_on=$2 where id=$1", [cycleId, daysFromNow(0)]);
    expect(await w.k.notifications.sendReminders(daysFromNow(0))).toBe(2);
    await w.drain();
    expect(w.email.to(members[1]!.email).some((x) => x.subject.includes("is due today"))).toBe(true);
  });
});

describe("after your pot", () => {
  it("Home keeps showing what you still owe once you've had your pot", async () => {
    const { owner, cycleId } = await w.runningCircle(3);
    await w.pay(owner, cycleId);
    await w.db.query("update cycles set status='paid_out',paid_out_at=now() where id=$1", [cycleId]);
    const home = (await owner.req("GET", "/api/v1/me/home")).json;
    expect(home.afterPot).toMatchObject([{ circle: "Office circle", receivedMinor: 3_000_000, left: 2 }]);
  });
});

describe("the live chat room", () => {
  it("a member gets a one-time pass; someone outside the circle doesn't", async () => {
    const { owner, circleId } = await w.runningCircle(2);
    const r = await owner.req("POST", `/api/v1/circles/${circleId}/live`, {});
    expect(r.status).toBe(201);
    expect(await useLivePass(w.k.kv, r.json.pass)).toEqual({ circleId, userId: owner.id });
    expect(await useLivePass(w.k.kv, r.json.pass)).toBeNull();
    const stranger = await new w.Client().signUp("Stranger");
    expect((await stranger.req("POST", `/api/v1/circles/${circleId}/live`, {})).status).toBe(404);
  });

  it("a post tells the whole room; a private message tells only the two people in it", async () => {
    const { owner, members, circleId } = await w.runningCircle(3);
    await members[1]!.req("POST", `/api/v1/circles/${circleId}/wall`, { body: "Paid!" });
    await members[1]!.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "Quick question" });
    expect(w.live.told).toMatchObject([
      { circleId, event: { kind: "wall", post: { body: "Paid!" } }, to: [] },
      { circleId, event: { kind: "messages", message: { body: "Quick question" } }, to: [members[1]!.id, owner.id] },
    ]);
  });
});
