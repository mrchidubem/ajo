import type { Q } from "./db.js";

/** Who did what to money and access. Written in the same transaction as the change. */
export const audit = (q: Q, action: string, target: string, detail?: object | null, actorId: string | null = null) =>
  q.query("insert into audit_log(actor_id,action,target,detail) values ($1,$2,$3,$4)", [
    actorId,
    action,
    target,
    detail ? JSON.stringify(detail) : null,
  ]);

/** The same, for things that must be reported once however many times they are seen. */
export const auditOnce = (
  q: Q,
  action: string,
  target: string,
  detail?: object | null,
  actorId: string | null = null,
) =>
  q.query(
    `insert into audit_log(actor_id,action,target,detail)
     select $1,$2,$3,$4 where not exists (select 1 from audit_log where action=$2 and target=$3)`,
    [actorId, action, target, detail ? JSON.stringify(detail) : null],
  );
