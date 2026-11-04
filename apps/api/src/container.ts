import type { Config } from "./config.js";
import { Sealer } from "./kernel/crypto.js";
import type { Db } from "./kernel/db.js";
import type { Logger } from "./kernel/logger.js";
import type {
  BreachedPasswords,
  EmailSender,
  JobQueue,
  KeyValue,
  PaymentProvider,
  PayoutProvider,
} from "./kernel/ports.js";
import { RateLimiter } from "./kernel/rate-limit.js";
import { AdminRepository } from "./modules/admin/repository.js";
import { AdminService } from "./modules/admin/service.js";
import { PasswordResetRepository, SessionRepository } from "./modules/auth/repository.js";
import { AuthService } from "./modules/auth/service.js";
import { CircleRepository } from "./modules/circles/repository.js";
import { CircleService } from "./modules/circles/service.js";
import { ContributionRepository } from "./modules/contributions/repository.js";
import { ContributionService } from "./modules/contributions/service.js";
import { LedgerRepository } from "./modules/ledger/repository.js";
import { LedgerService } from "./modules/ledger/service.js";
import { MeRepository } from "./modules/me/repository.js";
import { MeService } from "./modules/me/service.js";
import { NotificationRepository } from "./modules/notifications/repository.js";
import { NotificationService } from "./modules/notifications/service.js";
import { PayoutRepository } from "./modules/payouts/repository.js";
import { PayoutService } from "./modules/payouts/service.js";
import { SupportRepository } from "./modules/support/repository.js";
import { SupportService } from "./modules/support/service.js";
import { UserRepository } from "./modules/users/repository.js";
import { UserService } from "./modules/users/service.js";
import { WebhookRepository } from "./modules/webhooks/repository.js";
import { WebhookService } from "./modules/webhooks/service.js";

/** Everything that talks to the outside world. The only things a test replaces. */
export interface Edges {
  db: Db;
  kv: KeyValue;
  queue: JobQueue;
  email: EmailSender;
  payments: PaymentProvider;
  payouts: PayoutProvider;
  breached: BreachedPasswords;
  log: Logger;
  /** Where an unexpected error is reported. Sentry in production. */
  report: (error: unknown, requestId?: string) => void;
}

/** The one place services are built. Read top to bottom, this is how Ajo fits together. */
export function buildContainer(cfg: Config, edges: Edges) {
  const { db, kv, queue, email, payments, payouts: payoutProvider, breached, log } = edges;
  const sealer = new Sealer(cfg.DATA_KEY);
  const rate = new RateLimiter(kv);

  const userRepo = new UserRepository();
  const sessionRepo = new SessionRepository();
  const ledgerRepo = new LedgerRepository();
  const circleRepo = new CircleRepository();

  const notifications = new NotificationService(db, new NotificationRepository(), email, queue, cfg);
  const ledger = new LedgerService(db, ledgerRepo, payments, log);
  const auth = new AuthService(
    db,
    userRepo,
    sessionRepo,
    new PasswordResetRepository(),
    kv,
    rate,
    notifications,
    breached,
    sealer,
    cfg,
  );
  const users = new UserService(db, userRepo, sessionRepo, auth, notifications, payoutProvider, breached, sealer);
  const circles = new CircleService(db, circleRepo, ledgerRepo, ledger, notifications, cfg);
  const contributions = new ContributionService(
    db,
    new ContributionRepository(),
    ledgerRepo,
    userRepo,
    notifications,
    payments,
    queue,
    sealer,
    log,
    cfg,
  );
  const payouts = new PayoutService(db, new PayoutRepository(), ledgerRepo, notifications, payoutProvider, log, cfg);
  const webhooks = new WebhookService(
    db,
    new WebhookRepository(),
    contributions,
    payouts,
    queue,
    cfg.PAYSTACK_SECRET_KEY,
    log,
  );
  const me = new MeService(db, new MeRepository(), circleRepo, userRepo);
  const support = new SupportService(db, new SupportRepository());
  const admin = new AdminService(db, new AdminRepository(), ledgerRepo, ledger, payments);

  return {
    cfg,
    ...edges,
    rate,
    auth,
    users,
    circles,
    contributions,
    payouts,
    webhooks,
    ledger,
    notifications,
    me,
    support,
    admin,
  };
}
export type Container = ReturnType<typeof buildContainer>;
