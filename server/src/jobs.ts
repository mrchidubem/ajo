import { addPeriod } from "./app.js";
import { tx, type Q } from "./db.js";
import { poolBalance, post, reconcile } from "./ledger.js";
import { naira, type Deps } from "./ports.js";

const audit = (c: Q, action: string, target: string, detail?: object, actor: string | null = null) =>
  c.query("insert into audit_log(actor_id,action,target,detail) values ($1,$2,$3,$4)", [actor, action, target, detail ? JSON.stringify(detail) : null]);

const outbox = (c: Q, type: string, dedupeKey: string, payload: { to: string; subject: string; text: string }) =>
  c.query("insert into outbox(type,dedupe_key,payload) values ($1,$2,$3) on conflict (dedupe_key) do nothing", [type, dedupeKey, JSON.stringify(payload)]);

// ---------- webhook events ----------

export async function processPaystackEvent(deps: Deps, eventId: string) {
  const { db, payments } = deps;
  const r = await db.query("select * from webhook_events where id=$1", [eventId]);
  const ev = r.rows[0];
  if (!ev || ev.processed_at) return;
  const data = ev.payload.data ?? {};
  const markDone = (c: Q) => c.query("update webhook_events set processed_at=now() where id=$1 and processed_at is null", [eventId]);

  if (ev.type === "charge.success") {
    const found = await db.query("select id from contributions where reference=$1", [data.reference ?? ""]);
    if (!found.rowCount) {
      // unknown reference: nothing to apply, but it is recorded for a person to look at
      await tx(db, async (c) => {
        await audit(c, "payment.unknown_reference", String(data.reference), { eventId });
        await markDone(c);
      });
      return;
    }
    // never trust the webhook's own claim: ask Paystack, outside any transaction
    const v = await payments.verify(data.reference);
    const fullyPaid = await tx(db, async (c) => {
      const row = (await c.query(
        `select p.*,y.circle_id,y.number,ci.name as circle_name,u.email,u.name as user_name from contributions p
         join cycles y on y.id=p.cycle_id join circles ci on ci.id=y.circle_id join users u on u.id=p.user_id
         where p.reference=$1 for update of p`, [data.reference])).rows[0];
      if (row.status === "paid") {
        await markDone(c);
        return null;
      }
      if (v.status !== "success" || v.amountMinor !== row.amount_minor || v.currency !== "NGN" || v.reference !== row.reference) {
        await c.query("update contributions set status='failed' where id=$1", [row.id]);
        await audit(c, "payment.mismatch", row.id, { expected: row.amount_minor, got: v.amountMinor, status: v.status, currency: v.currency });
        await markDone(c);
        return null;
      }
      const already = await c.query("select 1 from contributions where cycle_id=$1 and user_id=$2 and status='paid'", [row.cycle_id, row.user_id]);
      if (already.rowCount) {
        // the member was charged twice. The ledger must not count it as a contribution; a person refunds it.
        await c.query("update contributions set status='failed' where id=$1", [row.id]);
        await audit(c, "payment.duplicate_refund_due", row.id, { amount: row.amount_minor, reference: row.reference });
        await markDone(c);
        return null;
      }
      const memo = `${row.user_name} paid cycle ${row.number}`;
      await post(c, {
        kind: "contribution",
        reference: `contribution:${row.id}`,
        memo,
        legs: [
          { kind: "provider_clearing", amountMinor: row.amount_minor },
          { kind: "circle_pool", circleId: row.circle_id, amountMinor: -row.amount_minor },
        ],
      });
      await c.query("update contributions set status='paid', paid_at=now() where id=$1", [row.id]);
      await outbox(c, "receipt", `receipt:${row.id}`, {
        to: row.email,
        subject: `Receipt: ${naira(row.amount_minor)} to ${row.circle_name}`,
        text: `We received your ${naira(row.amount_minor)} contribution to ${row.circle_name}, cycle ${row.number}.\nReference: ${row.reference}\nTest mode: no real money moved.`,
      });
      await markDone(c);
      const left = await c.query(
        `select count(*)::int as n from memberships m where m.circle_id=$1 and not exists
         (select 1 from contributions p where p.cycle_id=$2 and p.user_id=m.user_id and p.status='paid')`,
        [row.circle_id, row.cycle_id],
      );
      return left.rows[0].n === 0 ? (row.cycle_id as string) : null;
    });
    if (fullyPaid) await deps.jobs.enqueue("payout", `payout-${fullyPaid}`, { id: fullyPaid });
    return;
  }

  if (ev.type === "transfer.success" || ev.type === "transfer.failed" || ev.type === "transfer.reversed") {
    await tx(db, async (c) => {
      // the transfer's reference is the cycle id
      const uuidOk = /^[0-9a-f-]{36}$/i.test(String(data.reference ?? ""));
      const y = uuidOk ? (await c.query("select y.*,ci.name as circle_name,ci.owner_id from cycles y join circles ci on ci.id=y.circle_id where y.id=$1 for update of y", [data.reference])).rows[0] : null;
      if (!y) {
        await audit(c, "transfer.unknown_reference", String(data.reference), { eventId });
        await markDone(c);
        return;
      }
      const amount = (await c.query("select coalesce(sum(amount_minor),0)::bigint as a from contributions where cycle_id=$1 and status='paid'", [y.id])).rows[0].a as number;
      const settle = `settle:${y.id}:${y.payout_attempt}`;
      if (ev.type === "transfer.success") {
        await post(c, {
          kind: "payout_settled",
          reference: settle,
          memo: `Transfer settled, cycle ${y.number}`,
          legs: [
            { kind: "payout_clearing", amountMinor: amount },
            { kind: "provider_clearing", amountMinor: -amount },
          ],
        });
        await audit(c, "payout.settled", y.id);
      } else {
        const settled = await c.query("select 1 from ledger_transactions where reference=$1", [settle]);
        if (settled.rowCount) {
          await post(c, {
            kind: "payout_unsettled",
            reference: `unsettle:${y.id}:${y.payout_attempt}`,
            memo: `Transfer reversed, cycle ${y.number}`,
            legs: [
              { kind: "provider_clearing", amountMinor: amount },
              { kind: "payout_clearing", amountMinor: -amount },
            ],
          });
        }
        if (y.status === "paid_out") {
          await post(c, {
            kind: "payout_reversal",
            reference: `payout-reversal:${y.id}:${y.payout_attempt}`,
            memo: `Payout failed and returned to the pool, cycle ${y.number}`,
            legs: [
              { kind: "payout_clearing", amountMinor: amount },
              { kind: "circle_pool", circleId: y.circle_id, amountMinor: -amount },
            ],
          });
        }
        // back for a retry with the same reference, and a person is told
        await c.query("update cycles set status='open', paid_out_at=null where id=$1", [y.id]);
        await c.query("update circles set status='running' where id=$1", [y.circle_id]);
        await audit(c, "payout.failed", y.id, { type: ev.type, attempt: y.payout_attempt });
        const owner = (await c.query("select email from users where id=$1", [y.owner_id])).rows[0];
        await outbox(c, "payout_failed", `payout-failed:${y.id}:${y.payout_attempt}`, {
          to: owner.email,
          subject: `A payout in ${y.circle_name} failed and will be retried`,
          text: `The payout for cycle ${y.number} of ${y.circle_name} failed. The money is back in the pool and Ajo will retry.`,
        });
      }
      await markDone(c);
    });
    return;
  }

  await markDone(db);
}

// ---------- payouts, exactly once ----------

export async function payoutCycle(deps: Deps, cycleId: string): Promise<"paid" | "skipped" | "held"> {
  const { db, payouts } = deps;
  // the claim: one short transaction. One row changed means this worker owns the payout.
  const claim = await db.query(
    `update cycles y set status='paying', payout_attempt=payout_attempt+1, claimed_at=now()
     where id=$1 and status='open' and not exists (
       select 1 from memberships m where m.circle_id=y.circle_id and not exists
         (select 1 from contributions p where p.cycle_id=y.id and p.user_id=m.user_id and p.status='paid'))
     returning id`,
    [cycleId],
  );
  if (!claim.rowCount) return "skipped";
  return finishPayout(deps, cycleId, payouts);
}

async function finishPayout(deps: Deps, cycleId: string, payouts: Deps["payouts"]): Promise<"paid" | "held"> {
  const { db } = deps;
  const info = (await db.query(
    `select y.*,c.name as circle_name,c.frequency,c.contribution_minor,u.email,u.name as recipient_name,u.recipient_code,
      (select coalesce(sum(p.amount_minor),0)::bigint from contributions p where p.cycle_id=y.id and p.status='paid') as pot
     from cycles y join circles c on c.id=y.circle_id join users u on u.id=y.recipient_id where y.id=$1`,
    [cycleId],
  )).rows[0];

  if (payouts.needsRecipient && !info.recipient_code) {
    await tx(db, async (c) => {
      await c.query("update cycles set status='open' where id=$1 and status='paying'", [cycleId]);
      await audit(c, "payout.held_no_account", cycleId);
      await outbox(c, "payout_held", `payout-held:${cycleId}`, {
        to: info.email,
        subject: `Add your bank account to receive ${naira(info.pot)}`,
        text: `Your payout from ${info.circle_name} is ready. Add your bank account in Ajo so it can be sent.`,
      });
    });
    return "held";
  }

  // no lock and no transaction is held while the provider is called. A retry uses the same reference.
  const t = await payouts.transfer({ amountMinor: info.pot, recipientCode: info.recipient_code, reference: cycleId, reason: `${info.circle_name} cycle ${info.number}` });

  await tx(db, async (c) => {
    const y = await c.query("update cycles set status='paid_out', transfer_code=$2, paid_out_at=now() where id=$1 and status='paying' returning number", [cycleId, t.transferCode]);
    if (!y.rowCount) return; // a failure event moved it back while the provider answered
    if ((await poolBalance(c, info.circle_id)) < info.pot) throw new Error(`pool below pot for cycle ${cycleId}`);
    await post(c, {
      kind: "payout",
      reference: `payout:${cycleId}:${info.payout_attempt}`,
      memo: `Paid ${info.recipient_name}, cycle ${info.number}`,
      legs: [
        { kind: "circle_pool", circleId: info.circle_id, amountMinor: info.pot },
        { kind: "payout_clearing", amountMinor: -info.pot },
      ],
    });
    const next = (await c.query("select user_id from memberships where circle_id=$1 and payout_position>(select payout_position from memberships where circle_id=$1 and user_id=$2) order by payout_position limit 1", [info.circle_id, info.recipient_id])).rows[0];
    if (next) {
      await c.query("insert into cycles(circle_id,number,due_on,recipient_id) values ($1,$2,$3,$4) on conflict (circle_id,number) do nothing", [info.circle_id, info.number + 1, addPeriod(info.due_on, info.frequency), next.user_id]);
    } else {
      await c.query("update circles set status='finished' where id=$1", [info.circle_id]);
    }
    await audit(c, "payout.sent", cycleId, { amount: info.pot, transfer: t.transferCode, attempt: info.payout_attempt });
    await outbox(c, "payout", `payout:${cycleId}:${info.payout_attempt}`, {
      to: info.email,
      subject: `${naira(info.pot)} is on its way to you`,
      text: `It is your turn in ${info.circle_name}: ${naira(info.pot)} has been sent for cycle ${info.number}.\nTest mode: no real money moved.`,
    });
  });
  return "paid";
}

/** Daily job: queue every fully paid open cycle, and pick up any payout a crash left half done. */
export async function payoutSweep(deps: Deps) {
  const { db } = deps;
  const ready = await db.query(
    `select y.id from cycles y where y.status='open' and not exists (
       select 1 from memberships m where m.circle_id=y.circle_id and not exists
         (select 1 from contributions p where p.cycle_id=y.id and p.user_id=m.user_id and p.status='paid'))`,
  );
  for (const { id } of ready.rows) await deps.jobs.enqueue("payout", `payout-${id}-${dayStamp()}`, { id });
  const stuck = await db.query("update cycles set claimed_at=now() where status='paying' and claimed_at<now()-interval '15 minutes' returning id");
  for (const { id } of stuck.rows) await finishPayout(deps, id, deps.payouts);
  return { queued: ready.rowCount, resumed: stuck.rowCount };
}
const dayStamp = () => new Date().toISOString().slice(0, 10);

// ---------- email ----------

/** Moves outbox rows onto the queue. The outbox row was written in the same transaction as the money. */
export async function publishOutbox(deps: Deps) {
  const rows = await deps.db.query("select id from outbox where published_at is null order by created_at limit 100");
  for (const { id } of rows.rows) {
    await deps.jobs.enqueue("email", id, { id });
    await deps.db.query("update outbox set published_at=now() where id=$1", [id]);
  }
  return rows.rowCount ?? 0;
}

export async function sendEmail(deps: Deps, outboxId: string) {
  const r = await deps.db.query("select * from outbox where id=$1", [outboxId]);
  const row = r.rows[0];
  if (!row || row.sent_at) return false;
  // the provider's idempotency key covers a crash between sending and marking
  await deps.mailer.send({ ...row.payload, idempotencyKey: row.id });
  await deps.db.query("update outbox set sent_at=now() where id=$1", [outboxId]);
  return true;
}

/** Daily: every unpaid member, 3 days and 1 day before the due date. dedupe_key makes each one once only. */
export async function sendReminders(deps: Deps, today = new Date().toISOString().slice(0, 10)) {
  const r = await deps.db.query(
    `select y.id as cycle_id,y.number,y.due_on,c.name,c.contribution_minor,u.id as user_id,u.email,($1::date+3) = y.due_on as three
     from cycles y join circles c on c.id=y.circle_id join memberships m on m.circle_id=c.id join users u on u.id=m.user_id
     where y.status='open' and y.due_on in ($1::date+3,$1::date+1)
       and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=u.id and p.status='paid')`,
    [today],
  );
  for (const x of r.rows) {
    const days = x.three ? 3 : 1;
    await outbox(deps.db, "reminder", `reminder:${x.cycle_id}:${x.user_id}:${days}`, {
      to: x.email,
      subject: `${naira(x.contribution_minor)} for ${x.name} is due in ${days} day${days > 1 ? "s" : ""}`,
      text: `Your contribution to ${x.name}, cycle ${x.number}, is due on ${x.due_on}. Open Ajo to pay.`,
    });
  }
  return r.rowCount ?? 0;
}

/** Re-queues any webhook whose enqueue was lost. */
export async function sweepEvents(deps: Deps) {
  const rows = await deps.db.query("select id from webhook_events where processed_at is null and received_at<now()-interval '1 minute' limit 200");
  for (const { id } of rows.rows) await deps.jobs.enqueue("paystack-event", `${id}-r${Math.floor(Date.now() / 60000)}`, { id });
  return rows.rowCount ?? 0;
}

export async function nightlyReconcile(deps: Deps) {
  const problems = await reconcile(deps.db);
  if (problems.length) console.error(JSON.stringify({ level: "error", msg: "reconciliation found problems", problems }));
  return problems;
}
