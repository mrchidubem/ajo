import type { Q } from "../../kernel/db.js";

export class SupportRepository {
  async insert(q: Q, userId: string, reference: string | null, message: string) {
    const r = await q.query("insert into support_reports(user_id,reference,message) values ($1,$2,$3) returning id", [
      userId,
      reference,
      message,
    ]);
    return r.rows[0].id as string;
  }
}
