import type { Config } from "./config.js";
import { type LiveRooms, NoLive } from "./kernel/live.js";
import { Sealer } from "./kernel/crypto.js";
import type { Db } from "./kernel/db.js";
import type { Logger } from "./kernel/logger.js";
import type {
  BreachedPasswords,
  EmailSender,
  IdentityProvider,
  JobQueue,
  KeyValue,
  PaymentProvider,
  PayoutProvider,
  TextSender,
  GoogleSignIn,
  PushSender,
} from "./kernel/ports.js";
import { RateLimiter } from "./kernel/rate-limit.js";
import { AccountRepository } from "./modules/account/repository.js";
import { AccountService } from "./modules/account/service.js";
import { AdminRepository } from "./modules/admin/repository.js";
import { AdminService } from "./modules/admin/service.js";
import { PasswordResetRepository, SessionRepository } from "./modules/auth/repository.js";
import { AuthService } from "./modules/auth/service.js";
import { CashRepository } from "./modules/cash/repository.js";
import { CashService } from "./modules/cash/service.js";
import { CircleRepository } from "./modules/circles/repository.js";
import { CircleService } from "./modules/circles/service.js";
import { ContributionRepository } from "./modules/contributions/repository.js";
import { ContributionService } from "./modules/contributions/service.js";
import { DisputeRepository } from "./modules/disputes/repository.js";
import { DisputeService } from "./modules/disputes/service.js";
import { LedgerRepository } from "./modules/ledger/repository.js";
import { LedgerService } from "./modules/ledger/service.js";
import { MeRepository } from "./modules/me/repository.js";
import { MeService } from "./modules/me/service.js";
import { NotificationRepository } from "./modules/notifications/repository.js";
import { NotificationService } from "./modules/notifications/service.js";
import { OpsRepository } from "./modules/ops/repository.js";
import { OpsService } from "./modules/ops/service.js";
import { PayoutRepository } from "./modules/payouts/repository.js";
import { PayoutService } from "./modules/payouts/service.js";
import { ProtectionRepository } from "./modules/protection/repository.js";
import { ProtectionService } from "./modules/protection/service.js";
import { SupportRepository } from "./modules/support/repository.js";
import { SupportService } from "./modules/support/service.js";
import { TrustRepository } from "./modules/trust/repository.js";
import { TrustService } from "./modules/trust/service.js";
import { TurnRepository } from "./modules/turns/repository.js";
import { TurnService } from "./modules/turns/service.js";
import { UserRepository } from "./modules/users/repository.js";
import { UserService } from "./modules/users/service.js";
import { WebhookRepository } from "./modules/webhooks/repository.js";
import { WebhookService } from "./modules/webhooks/service.js";
import { Reauth } from "./modules/auth/reauth.js";
import { QuickUnlockService, TrustedDeviceRepository } from "./modules/auth/quick-unlock.js";
import { GroupRepository } from "./modules/group/repository.js";
import { GroupService } from "./modules/group/service.js";

/** Everything that talks to the outside world. The only things a test replaces. */
export interface Edges {
  db: Db;
  kv: KeyValue;
  queue: JobQueue;
  email: EmailSender;
  payments: PaymentProvider;
  payouts: PayoutProvider;
  breached: BreachedPasswords;
  texts: TextSender;
  identity: IdentityProvider;
  push: PushSender;
  google: GoogleSignIn;
  log: Logger;
  /** Where an unexpected error is reported. Sentry in production. */
  report: (error: unknown, requestId?: string) => void;
  /** Live rooms for each circle's chat. Workers: a Durable Object per circle. Node: in this process. None: no live. */
  live?: LiveRooms;
}

/** The one place services are built. Read top to bottom, this is how Ajo fits together. */
export function buildContainer(cfg: Config, edges: Edges) {
  const {
    db,
    kv,
    queue,
    email,
    payments,
    payouts: payoutProvider,
    breached,
    texts,
    identity,
    push,
    google,
    log,
  } = edges;
  const live = edges.live ?? new NoLive();
  const sealer = new Sealer(cfg.DATA_KEY);
  const rate = new RateLimiter(kv);

  const userRepo = new UserRepository();
  const sessionRepo = new SessionRepository();
  const ledgerRepo = new LedgerRepository();
  const circleRepo = new CircleRepository();

  const notifications = new NotificationService(db, new NotificationRepository(), email, texts, queue, cfg, push);
  const reauth = new Reauth(db, userRepo, kv, rate, notifications, cfg);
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
    google,
  );
  const quickUnlock = new QuickUnlockService(db, new TrustedDeviceRepository(), sessionRepo, reauth);
  const featuresOff = cfg.FEATURES_OFF.split(",")
    .map((f) => f.trim())
    .filter(Boolean);
  const users = new UserService(
    db,
    userRepo,
    sessionRepo,
    auth,
    notifications,
    payoutProvider,
    breached,
    sealer,
    texts,
    featuresOff,
    reauth,
  );
  const protectionRepo = new ProtectionRepository();
  const protection = new ProtectionService(db, protectionRepo, ledgerRepo, circleRepo, notifications, queue, log, cfg);
  const circles = new CircleService(db, circleRepo, ledgerRepo, ledger, notifications, protection, protectionRepo, cfg);
  const contributions = new ContributionService(
    db,
    new ContributionRepository(),
    ledgerRepo,
    userRepo,
    notifications,
    protection,
    payments,
    queue,
    sealer,
    log,
    cfg,
  );
  const payouts = new PayoutService(
    db,
    new PayoutRepository(),
    ledgerRepo,
    notifications,
    payoutProvider,
    protection,
    protectionRepo,
    log,
    cfg,
  );
  const account = new AccountService(
    db,
    new AccountRepository(),
    userRepo,
    sessionRepo,
    kv,
    notifications,
    payments,
    texts,
    identity,
    sealer,
    cfg,
    reauth,
    live,
  );
  const webhooks = new WebhookService(
    db,
    new WebhookRepository(),
    contributions,
    payouts,
    account,
    queue,
    cfg.PAYSTACK_SECRET_KEY,
    log,
  );
  const me = new MeService(db, new MeRepository(), circleRepo, userRepo);
  const support = new SupportService(db, new SupportRepository());
  const ops = new OpsService(
    db,
    new OpsRepository(),
    ledgerRepo,
    queue,
    kv,
    notifications,
    cfg.ADMIN_EMAILS.split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    edges.report,
  );
  const trustRepo = new TrustRepository();
  const trust = new TrustService(db, trustRepo, ledgerRepo, cfg);
  const turns = new TurnService(db, new TurnRepository(), circleRepo, trustRepo, notifications, cfg);
  const disputes = new DisputeService(db, new DisputeRepository(), contributions, notifications, cfg);
  const cash = new CashService(db, new CashRepository(), ledgerRepo, protection, protectionRepo, notifications, cfg);
  const admin = new AdminService(db, new AdminRepository(), ledgerRepo, ledger, payments);
  const group = new GroupService(db, new GroupRepository(), notifications, cfg, kv, live);

  return {
    cfg,
    ...edges,
    live,
    rate,
    auth,
    quickUnlock,
    users,
    circles,
    contributions,
    payouts,
    protection,
    webhooks,
    ledger,
    notifications,
    me,
    support,
    admin,
    ops,
    account,
    trust,
    turns,
    disputes,
    cash,
    group,
  };
}
export type Container = ReturnType<typeof buildContainer>;
