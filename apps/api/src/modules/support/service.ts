import { audit } from "../../kernel/audit.js";
import { type Db, tx } from "../../kernel/db.js";
import type { SupportRepository } from "./repository.js";

export class SupportService {
  constructor(
    private readonly db: Db,
    private readonly repo: SupportRepository,
  ) {}

  /** A report lands in the admin review list through the audit log. */
  report(userId: string, reference: string | undefined, message: string) {
    return tx(this.db, async (q) => {
      const id = await this.repo.insert(q, userId, reference ?? null, message);
      await audit(q, "support.reported", id, { reference: reference ?? null, message: message.slice(0, 300) }, userId);
      return id;
    });
  }
}
