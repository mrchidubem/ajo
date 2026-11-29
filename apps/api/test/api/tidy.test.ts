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

describe("private messages between any two members", () => {
  it("anyone can write privately to anyone in the circle, and only the two of them see it", async () => {
    const { members, circleId } = await w.runningCircle(3);
    const [, b, c] = members;
    const sent = await b!.req("POST", `/api/v1/circles/${circleId}/messages`, {
      body: "Can we swap turns?",
      toUserId: c!.id,
    });
    expect(sent.status).toBe(201);
    const inbox = async (m: C) =>
      ((await m.req("GET", `/api/v1/circles/${circleId}/messages`)).json.messages as { body: string }[]).map(
        (x) => x.body,
      );
    expect(await inbox(c!)).toContain("Can we swap turns?");
    expect(await inbox(b!)).toContain("Can we swap turns?");
    expect(await inbox(members[0]!)).not.toContain("Can we swap turns?");
    // with no name it still goes to the owner, as before
    await c!.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "Hello owner" });
    expect(await inbox(members[0]!)).toContain("Hello owner");
  });
});

describe("files in chat", () => {
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  ]).toString("base64");
  const pdf = Buffer.from("%PDF-1.4\n%test\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").toString("base64");

  it("a photo goes on the group chat; every member sees it, a stranger doesn't", async () => {
    const { members, circleId } = await w.runningCircle(3);
    const up = await members[1]!.req("POST", `/api/v1/circles/${circleId}/files`, { name: "receipt.png", base64: png });
    expect(up.status).toBe(201);
    expect(up.json).toMatchObject({ name: "receipt.png", type: "image/png" });
    // before it's sent, only the uploader can open it
    expect((await members[2]!.req("GET", `/api/v1/circles/${circleId}/files/${up.json.id}`)).status).toBe(404);
    expect((await members[1]!.req("POST", `/api/v1/circles/${circleId}/wall`, { fileId: up.json.id })).status).toBe(
      201,
    );
    const wall = (await members[2]!.req("GET", `/api/v1/circles/${circleId}/wall`)).json.posts;
    expect(wall[0].file).toMatchObject({ id: up.json.id, type: "image/png" });
    expect((await members[2]!.req("GET", `/api/v1/circles/${circleId}/files/${up.json.id}`)).status).toBe(200);
    const stranger = await new w.Client().signUp("Stranger");
    expect((await stranger.req("GET", `/api/v1/circles/${circleId}/files/${up.json.id}`)).status).toBe(404);
    // a file goes with one message only
    expect((await members[1]!.req("POST", `/api/v1/circles/${circleId}/wall`, { fileId: up.json.id })).json.code).toBe(
      "BAD_FILE",
    );
  });

  it("a PDF in a private chat is seen only by the two people in it", async () => {
    const { members, circleId } = await w.runningCircle(3);
    const [a, b, c] = members;
    const up = await b!.req("POST", `/api/v1/circles/${circleId}/files`, { name: "statement.pdf", base64: pdf });
    expect(up.json.type).toBe("application/pdf");
    await b!.req("POST", `/api/v1/circles/${circleId}/messages`, { toUserId: c!.id, fileId: up.json.id });
    const get = (m: C) => m.req("GET", `/api/v1/circles/${circleId}/files/${up.json.id}`);
    expect((await get(c!)).status).toBe(200);
    expect((await get(b!)).status).toBe(200);
    expect((await get(a!)).status).toBe(404);
  });

  it("only photos and PDFs, told by their bytes: a renamed file is refused", async () => {
    const { owner, circleId } = await w.runningCircle(2);
    const fake = Buffer.from("MZ this is not a photo").toString("base64");
    expect(
      (await owner.req("POST", `/api/v1/circles/${circleId}/files`, { name: "photo.jpg", base64: fake })).json.code,
    ).toBe("BAD_FILE");
    // an empty message with no file is still refused
    expect((await owner.req("POST", `/api/v1/circles/${circleId}/wall`, { body: "" })).status).toBe(422);
  });
});

describe("chat that feels instant", () => {
  it("a post comes straight back, and a private message says when it was seen", async () => {
    const { members, circleId } = await w.runningCircle(2);
    const [a, b] = members;
    const post = await a!.req("POST", `/api/v1/circles/${circleId}/wall`, { body: "Morning all" });
    expect(post.json).toMatchObject({ body: "Morning all", mine: true, canRemove: true });
    const sent = await a!.req("POST", `/api/v1/circles/${circleId}/messages`, { body: "Hi Bola", toUserId: b!.id });
    expect(sent.json).toMatchObject({ body: "Hi Bola", readAt: null });
    w.live.told.length = 0;
    await b!.req("GET", `/api/v1/circles/${circleId}/messages`);
    expect(w.live.told).toEqual([{ circleId, event: { kind: "read", by: b!.id }, to: [a!.id] }]);
    const mine = (await a!.req("GET", `/api/v1/circles/${circleId}/messages`)).json.messages[0];
    expect(mine.readAt).not.toBeNull();
  });

  it("a voice note is a file like a photo", async () => {
    const { owner, circleId } = await w.runningCircle(2);
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81]).toString(
      "base64",
    );
    const up = await owner.req("POST", `/api/v1/circles/${circleId}/files`, { name: "voice-note.webm", base64: webm });
    expect(up.json.type).toBe("audio/webm");
    expect((await owner.req("POST", `/api/v1/circles/${circleId}/wall`, { fileId: up.json.id })).status).toBe(201);
  });

  it("the owner can rename the circle; a member can't", async () => {
    const { owner, members, circleId } = await w.runningCircle(2);
    expect((await members[1]!.req("PUT", `/api/v1/circles/${circleId}/name`, { name: "Hijack" })).json.code).toBe(
      "NOT_OWNER",
    );
    expect((await owner.req("PUT", `/api/v1/circles/${circleId}/name`, { name: "Office savings 2027" })).status).toBe(
      200,
    );
    expect((await owner.req("GET", `/api/v1/circles/${circleId}`)).json.circle.name).toBe("Office savings 2027");
  });
});
