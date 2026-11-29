import {
  type CircleDetailDto,
  type CircleSummaryDto,
  COMMITMENT_VERSION,
  earlyTurnCount,
  MAX_UNSTARTED,
  START_CLOSE_DAYS,
  CreateCircle,
  type CreatedInviteDto,
  DEFAULT_GRACE_DAYS,
  DEFAULT_HOLDBACK_PCT,
  HOLDBACK_CHOICES,
  holdbackMinor,
  type InviteDto,
  type MemberDto,
  type MemberRecordDto,
  paymentFeeMinor,
  type PaymentStatusDto,
  type ReceiptDto,
  type StatementDto,
} from "@ajo/shared";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import {
  clock,
  dayFull,
  dayLong,
  dayShort,
  daysUntil,
  firstName,
  koboFromText,
  lagosDay,
  moment,
  monthYear,
  naira,
  shortRef,
  todayInLagos,
} from "../lib/format";
import { inked, useLang } from "../lib/lang";
import { safeNext, useMe, useSession } from "../lib/session";
import { forgetAnswers, useQuery } from "../lib/use-query";
import {
  Art,
  Avatar,
  Badge,
  Button,
  Card,
  CardHead,
  Cover,
  Dialog,
  Empty,
  errorText,
  Failed,
  Field,
  Icon,
  LinkButton,
  Loaded,
  Loading,
  MaskToggle,
  NameRing,
  Notice,
  Page,
  Paper,
  Scroll,
  Spinner,
  Stamp,
  Toggle,
  stampLean,
  Stat,
  td,
  th,
  ThemeToggle,
  useAmountsHidden,
} from "../ui";
import { DateField, LangSelect, Picker } from "../ui/pickers";
import { Seal, SealedRing, SealMeter } from "../ui/seal";
import { Brand } from "../ui/brand";
import { check, useSubmit } from "./auth";
import { MessagesTab } from "./chat";
import { CircleCard, monogram, Segments as ProgressBar } from "./circle-card";
import {
  BookTab,
  CashTab,
  DisputesTab,
  FeeLines,
  PayDebtSheet,
  AutopayChoice,
  PayButton,
  type PayMethod,
  PayMethodCards,
  PaySteps,
  PotDay,
  PotBand,
  ProtectionPanel,
  ReadAloud,
  ReceiptProof,
  ShareRing,
  TurnsTab,
  usePayCheckout,
} from "./tools";

type T = ReturnType<typeof useLang>["t"];
const frequencyWord = (f: string, t: T) => (f === "weekly" ? t("weekly") : t("monthly"));
/** A big circle's ring can't fit full names. */
const ringNames = (names: string[]) => (names.length > 8 ? names.map(firstName) : names);

// ---------- The list ----------
type CircleFilter = "all" | "running" | "forming" | "finished";

export function Circles() {
  const { t } = useLang();
  const circles = useQuery<{ circles: CircleSummaryDto[] }>("/circles");
  const [show, setShow] = useState<CircleFilter>("all");
  const { state } = useLocation();
  const notice = (state as { notice?: string } | null)?.notice;
  return (
    <Page
      title={t("Circles")}
      sub={t("Every savings circle you belong to.")}
      right={
        <LinkButton to="/circles/new" kind="ink">
          <Icon name="plus" size={16} />
          {t("New circle")}
        </LinkButton>
      }
    >
      {notice && (
        <div className="mb-4" role="status">
          <Notice>{notice}</Notice>
        </div>
      )}
      <Loaded query={circles}>
        {({ circles: list }) => {
          if (!list.length)
            return (
              <Card className="py-6">
                <SealMeter seed="first circle" total={5} done={0} label={t("{a} of {b} joined", { a: 0, b: 5 })} />
                <h2 className="mt-3 font-semibold text-[16px]">{t("Start your first circle")}</h2>
                <p className="mt-1 max-w-[42ch] text-[14px] text-ink-2">
                  {t("Create one and invite your people, or open an invite link someone sent you.")}
                </p>
                <LinkButton to="/circles/new" kind="ink" className="mt-4">
                  {t("Create a circle")}
                </LinkButton>
              </Card>
            );
          const count = (f: CircleFilter) => (f === "all" ? list.length : list.filter((c) => c.status === f).length);
          const tabs: [CircleFilter, string][] = [
            ["all", t("All")],
            ["running", t("Active")],
            ["forming", t("Filling up")],
            ["finished", t("Finished")],
          ];
          const shown = show === "all" ? list : list.filter((c) => c.status === show);
          const visible = tabs.filter(([f]) => f === "all" || count(f) > 0);
          return (
            <>
              {/* phones: one full-width segmented bar, equal columns; computers: pills */}
              <div
                role="tablist"
                aria-label={t("Circles")}
                className="segmented mb-4 md:mb-5"
                style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` }}
              >
                {visible.map(([f, label]) => (
                  <button
                    key={f}
                    type="button"
                    role="tab"
                    aria-selected={show === f}
                    onClick={() => setShow(f)}
                    className={`segmented-item ${show === f ? "on" : ""}`}
                  >
                    <span className="truncate">{label}</span>
                    <span className="segmented-count num">{count(f)}</span>
                  </button>
                ))}
              </div>
              <ul className="grid gap-3.5 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
                {shown.map((c) => (
                  <li key={c.id} className="flex">
                    <div className="flex w-full flex-col [&>a]:flex-1">
                      <CircleCard c={c} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

// ---------- New circle ----------
type Draft = {
  name: string;
  amount: string;
  size: number;
  frequency: "monthly" | "weekly";
  startsOn: string;
  holdbackPct: number;
  graceDays: number;
  moneyMode: "online" | "cash";
  turnMode: "owner" | "choose";
  earlyTurnCheck: boolean;
};
const dayPlus = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const newDraft = (): Draft => ({
  name: "",
  amount: "10,000",
  size: 5,
  frequency: "monthly",
  startsOn: dayPlus(todayInLagos(), 7),
  holdbackPct: DEFAULT_HOLDBACK_PCT,
  graceDays: DEFAULT_GRACE_DAYS,
  moneyMode: "online",
  turnMode: "owner",
  earlyTurnCheck: true,
});
const draftBody = (d: Draft) => ({
  name: d.name,
  contributionMinor: koboFromText(d.amount),
  frequency: d.frequency,
  maxMembers: d.size,
  startsOn: d.startsOn,
  graceDays: d.graceDays,
  holdbackPct: d.moneyMode === "cash" ? 0 : d.holdbackPct,
  moneyMode: d.moneyMode,
  turnMode: d.turnMode,
  earlyTurnCheck: d.moneyMode === "online" && d.earlyTurnCheck !== false,
});

function Segments<V extends string>({
  label,
  value,
  onChange,
  options,
}: { label: string; value: V; onChange: (v: V) => void; options: readonly (readonly [V, string])[] }) {
  return (
    <fieldset>
      <legend className="font-medium text-[12.5px] text-ink-2">{label}</legend>
      <div className="mt-1 grid grid-cols-2 gap-0.5 rounded-[6px] border border-line bg-sunk p-0.5">
        {options.map(([x, word]) => (
          <button
            key={x}
            type="button"
            aria-pressed={value === x}
            onClick={() => onChange(x)}
            className={`min-h-9 px-2 text-[13px] transition-colors ${value === x ? "seg-on font-semibold" : "text-ink-2 hover:text-ink"}`}
          >
            {word}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** The ring being built, as you type. You see what you're making before anyone asks you for anything. */
function RingPreview({ draft }: { draft: Draft }) {
  const { t } = useLang();
  const kobo = koboFromText(draft.amount);
  const count = Math.min(Math.max(draft.size || 2, 2), 50);
  const pot = kobo * count;
  const seats = Array.from({ length: count }, (_, i) =>
    i === 0 ? t("Your turn") : count > 8 ? String(i + 1) : t("Turn {n}", { n: i + 1 }),
  );
  const rounds = draft.frequency === "weekly" ? t("{n} weeks", { n: count }) : t("{n} months", { n: count });
  return (
    <div className="grid gap-4">
      <div className="paper bg-sunk/40 px-4 py-5 md:px-6 md:py-6">
        <p className="tiny-caps text-muted">{t("What everyone is signing up for")}</p>
        <div className="mt-4">
          <SealedRing seed={draft.name || "your circle"}>
            <NameRing
              names={seats}
              open={seats.flatMap((_, i) => (i === 0 ? [] : [i]))}
              label={t("{a} of {b} joined", { a: 1, b: count })}
            >
              <p className="tiny-caps text-muted">{t("Each pot")}</p>
              <p className="display my-1.5 text-[length:min(10cqi,48px)]">{naira(pot)}</p>
              <p className="tiny-caps text-muted">{rounds}</p>
            </NameRing>
          </SealedRing>
        </div>
        <p className="mt-4 text-[14px] text-ink-2 leading-relaxed">
          {t(
            "Saving alone, {pot} takes {rounds}. Here, the first person has it from the start, and everyone gets a turn. No loan, no interest.",
            {
              pot: naira(pot),
              rounds,
            },
          )}
        </p>
      </div>
      <Card>
        <dl className="divide-y divide-line text-[13.5px]">
          {[
            [t("Each member pays"), `${naira(kobo)} ${frequencyWord(draft.frequency, t)}`],
            [t("Each member receives"), t("{amount}, once", { amount: naira(pot) })],
            [t("Runs for"), rounds],
            [t("If someone is late"), t("{n} days of grace, then the pot goes out", { n: draft.graceDays })],
            ...(draft.moneyMode === "online" && draft.holdbackPct > 0
              ? [
                  [
                    t("Turn {n}", { n: 1 }),
                    t("Turn 1 gets {now} on their turn, and {rest} more once they've paid every time.", {
                      now: naira(pot - holdbackMinor(pot, draft.holdbackPct, kobo * (count - 1))),
                      rest: naira(holdbackMinor(pot, draft.holdbackPct, kobo * (count - 1))),
                    }),
                  ],
                ]
              : []),
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted">{k}</dt>
              <dd className="num text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

function CircleBuilder({
  draft,
  change,
  f,
  onSubmit,
  submitLabel,
  cancel,
}: {
  draft: Draft;
  change: (next: Partial<Draft>) => void;
  f: ReturnType<typeof useSubmit>;
  onSubmit: (e: FormEvent) => void;
  submitLabel: string;
  cancel?: ReactNode;
}) {
  const { t } = useLang();
  // the protection settings (grace days, holdback) are why people trust a circle: open from the start
  const [more, setMore] = useState(true);
  const moreHasError = !!(f.fields.startsOn || f.fields.graceDays || f.fields.holdbackPct);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
      <Card className="py-5 md:py-6">
        <form className="grid gap-4" onSubmit={onSubmit} noValidate>
          <Field
            label={t("Circle name")}
            placeholder={t("Office circle")}
            value={draft.name}
            onChange={(e) => change({ name: e.target.value })}
            error={f.fields.name}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("Each member pays (₦)")}
              prefix="₦"
              inputMode="numeric"
              value={draft.amount}
              onChange={(e) => change({ amount: e.target.value })}
              error={f.fields.contributionMinor}
            />
            <Field
              label={t("Number of members")}
              type="number"
              min={2}
              max={50}
              value={draft.size || ""}
              onChange={(e) => change({ size: Number(e.target.value) })}
              error={f.fields.maxMembers}
            />
          </div>
          <Segments
            label={t("How often")}
            value={draft.frequency}
            onChange={(frequency) => change({ frequency })}
            options={[
              ["monthly", t("Monthly")],
              ["weekly", t("Weekly")],
            ]}
          />
          <details
            open={more || moreHasError}
            onToggle={(e) => setMore(e.currentTarget.open)}
            className="border-line border-t pt-3"
          >
            <summary className="flex min-h-10 cursor-pointer items-center font-semibold text-[13.5px] underline-offset-4 hover:underline">
              {t("More choices")}
            </summary>
            <div className="mt-2 grid gap-4">
              <DateField
                label={t("First payment due")}
                min={todayInLagos()}
                value={draft.startsOn}
                onChange={(startsOn) => change({ startsOn })}
                error={f.fields.startsOn}
              />
              <Segments
                label={t("How the money moves")}
                value={draft.moneyMode}
                onChange={(moneyMode) => change({ moneyMode })}
                options={[
                  ["online", t("Through Ajo")],
                  ["cash", t("Cash, with a collector")],
                ]}
              />
              {draft.moneyMode === "cash" && (
                <p className="-mt-3 text-[13px] text-muted">
                  {t("Ajo never holds the cash. It keeps the record, and both sides confirm every handover.")}
                </p>
              )}
              <Segments
                label={t("Who decides the turns")}
                value={draft.turnMode}
                onChange={(turnMode) => change({ turnMode })}
                options={[
                  ["owner", t("I do")],
                  ["choose", t("Everyone picks their own")],
                ]}
              />
              {draft.moneyMode === "online" && (
                <div className="flex items-start justify-between gap-4 border-line border-y py-3.5">
                  <div>
                    <p className="font-semibold text-[14px] text-ink">{t("Early turns need trust")}</p>
                    <p className="mt-0.5 text-[13px] text-ink-2 leading-snug">
                      {t(
                        "The first half collect before they've paid in. Those turns go only to members with a checked identity who pay by autopay.",
                      )}
                    </p>
                  </div>
                  <Toggle
                    label={t("Early turns need trust")}
                    on={draft.earlyTurnCheck !== false}
                    onChange={(earlyTurnCheck) => change({ earlyTurnCheck })}
                  />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={t("Days of grace after the due date")}
                  type="number"
                  min={0}
                  max={14}
                  value={draft.graceDays}
                  onChange={(e) => change({ graceDays: Number(e.target.value) })}
                  error={f.fields.graceDays}
                />
                {draft.moneyMode === "online" && (
                  <Picker
                    label={t("Held back from early pots")}
                    value={String(draft.holdbackPct)}
                    onChange={(p) => change({ holdbackPct: Number(p) })}
                    options={HOLDBACK_CHOICES.map((p) => ({
                      value: String(p),
                      label: p === 0 ? t("Nothing") : `${p}%`,
                    }))}
                  />
                )}
              </div>
            </div>
          </details>
          {f.error && <Notice tone="hot">{f.error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button kind="hot" size="l" type="submit" disabled={f.busy}>
              {submitLabel}
            </Button>
            {cancel}
          </div>
        </form>
      </Card>
      <RingPreview draft={draft} />
    </div>
  );
}

export function NewCircle() {
  const { t } = useLang();
  const nav = useNavigate();
  const [draft, setDraft] = useState(newDraft);
  const mine = useQuery<{ circles: CircleSummaryDto[] }>("/circles");
  const unstarted = (mine.data?.circles ?? []).filter((c) => c.isOwner && c.status === "forming");
  const f = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = check(CreateCircle, draftBody(draft));
    if (!v.ok) return f.invalid(v.fields);
    void f.run(async () => {
      const r = await api.post<{ id: string }>("/circles", v.data);
      nav(`/circles/${r.id}`, { replace: true });
    });
  };
  return (
    <Page
      title={t("New circle")}
      sub={t("These rules are fixed once the circle starts, so everyone knows where they stand.")}
    >
      {unstarted.length >= MAX_UNSTARTED && (
        <div className="mb-4">
          <Notice tone="hot">
            {t("You have {n} circles that haven't started. Start one or cancel one first, so your list stays tidy.", {
              n: unstarted.length,
            })}{" "}
            <Link to="/circles" className="font-semibold underline underline-offset-4">
              {t("See them")}
            </Link>
          </Notice>
        </div>
      )}
      <CircleBuilder
        draft={draft}
        change={(next) => setDraft({ ...draft, ...next })}
        f={f}
        onSubmit={submit}
        submitLabel={t("Create circle")}
        cancel={
          <LinkButton to="/circles" kind="ghost" size="l">
            {t("Cancel")}
          </LinkButton>
        }
      />
    </Page>
  );
}

const DRAFT_KEY = "ajo-circle-draft";
const savedDraft = (): Draft | null => {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? { ...newDraft(), ...(JSON.parse(raw) as Partial<Draft>) } : null;
  } catch {
    return null;
  }
};
const keepDraft = (d: Draft | null) => {
  try {
    if (d) localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // no storage: they fill it in once more after signing up
  }
};

/** The first thing a new person does: build the circle, then say who they are. It waits for them while they do. */
export function StartCircle() {
  const { t } = useLang();
  const nav = useNavigate();
  const { me, checking } = useSession();
  const [params] = useSearchParams();
  const [draft, setDraft] = useState(() => savedDraft() ?? newDraft());
  const f = useSubmit();
  const asked = useRef(false);
  const create = useCallback(
    (body: ReturnType<typeof draftBody>) => {
      const v = check(CreateCircle, body);
      if (!v.ok) return f.invalid(v.fields);
      void f.run(async () => {
        const r = await api.post<{ id: string }>("/circles", v.data);
        keepDraft(null);
        nav(`/circles/${r.id}`, { replace: true });
      });
    },
    [f.invalid, f.run, nav],
  );
  // back from signing up: their circle was waiting
  useEffect(() => {
    if (asked.current || !me || params.get("resume") !== "1") return;
    asked.current = true;
    create(draftBody(draft));
  }, [me, params, draft, create]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = draftBody(draft);
    const v = check(CreateCircle, body);
    if (!v.ok) return f.invalid(v.fields);
    if (me) return create(body);
    keepDraft(draft);
    nav(`/signup?next=${encodeURIComponent("/start?resume=1")}`);
  };
  return (
    <div className="desk min-h-svh bg-sunk text-ink">
      <header className="shell-bar">
        <div className="mx-auto flex h-[54px] max-w-[1240px] items-center justify-between gap-4 px-4 md:px-10">
          <Link to="/" aria-label="Ajo home">
            <Brand />
          </Link>
          <span className="flex items-center gap-2.5">
            <LangSelect />
            <ThemeToggle />
            {!me && !checking && (
              <Link to="/signin" className="font-semibold text-[13.5px] text-ink-2 hover:text-hot">
                {t("Sign in")}
              </Link>
            )}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-[1240px] px-4 pt-6 pb-14 md:px-10 md:pt-8">
        <h1 className="display text-[24px] md:text-[28px]">{t("Build your circle.")}</h1>
        <p className="mt-2 mb-5 max-w-[54ch] text-[14.5px] text-ink-2 md:mb-6">
          {t("See exactly what it looks like first. You only tell us who you are when you're ready to invite people.")}
        </p>
        <CircleBuilder
          draft={draft}
          change={(next) => setDraft({ ...draft, ...next })}
          f={f}
          onSubmit={submit}
          submitLabel={me ? t("Create circle") : t("Save it and invite people")}
        />
      </main>
    </div>
  );
}

// ---------- One circle ----------
export function CircleDetail() {
  const { id = "", tab } = useParams();
  const { t } = useLang();
  const me = useMe();
  const detail = useQuery<CircleDetailDto>(`/circles/${id}`);
  return (
    <Loaded query={detail} whole>
      {(d) => {
        if (d.circle.status === "forming") return <Forming d={d} reload={detail.reload} />;
        if (d.circle.status === "cancelled") return <CancelledCircle d={d} />;
        const c = d.circle;
        const sub = [
          `${naira(c.contributionMinor)} ${frequencyWord(c.frequency, t)}`,
          t("{n} members", { n: d.members.length }),
          t("Started {date}", { date: dayShort(c.startsOn) }),
        ].join(" · ");
        // six tabs; the pages that belong together sit under one, with a small switch between them
        const groups: [string, string[]][] = [
          [t("Overview"), [""]],
          [t("Members"), ["members"]],
          [t("Money"), ["statement", "book", ...(c.moneyMode === "cash" ? ["cash"] : [])]],
          [t("Turns"), ["schedule", "turns"]],
          [t("Chat"), ["messages"]],
          [t("Settings"), ["settings", "disputes"]],
        ];
        const pageName: Record<string, string> = {
          statement: t("Statement"),
          book: t("Proof"),
          cash: t("Cash"),
          schedule: t("Who receives when"),
          turns: t("Swaps and votes"),
          settings: t("Settings"),
          disputes: t("Payment help"),
        };
        const off = (path: string) => {
          const name = { turns: "swaps", messages: "messages", disputes: "disputes", cash: "cash" }[path];
          return !!name && me.featuresOff.includes(name);
        };
        return (
          <div className="rise desk">
            <Cover top className="page-cover">
              <div className="paper mb-3.5 px-4 pt-3.5 md:mb-0 md:rounded-none md:border-0 md:shadow-none md:bg-transparent md:px-0 md:pt-0">
                <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2.5 pb-3 md:pt-6 md:pb-4">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <span aria-hidden className="monogram" style={{ background: monogram(c.id, c.name).colour }}>
                      {monogram(c.id, c.name).letters}
                    </span>
                    <div className="min-w-0">
                      <h1 className="display text-[20px] md:text-[26px]">{c.name}</h1>
                      <p className="mt-0.5 text-[12.5px] text-muted md:mt-1 md:text-[14px] md:text-ink-2">{sub}</p>
                    </div>
                  </div>
                  <ShareRing d={d} />
                </div>
                <CircleTabs
                  label={c.name}
                  groups={groups
                    .map(([name, pages]) => [name, pages.filter((p) => !off(p))] as [string, string[]])
                    .filter(([, pages]) => pages.length > 0)}
                  current={tab ?? ""}
                  id={id}
                />
              </div>
            </Cover>
            <PotDay d={d} />
            {!tab && <Overview d={d} id={id} reload={detail.reload} />}
            {tab && (
              <div className="mx-auto mt-3.5 max-w-[1240px] md:mt-6">
                {(() => {
                  const pages = (groups.find(([, p]) => p.includes(tab))?.[1] ?? []).filter((p) => !off(p));
                  return pages.length > 1 ? (
                    <div
                      role="tablist"
                      aria-label={c.name}
                      className="segmented mb-4 md:mb-5"
                      style={{ gridTemplateColumns: `repeat(${pages.length}, minmax(0, 1fr))` }}
                    >
                      {pages.map((p) => (
                        <Link
                          key={p}
                          role="tab"
                          aria-selected={tab === p}
                          to={`/circles/${id}/${p}`}
                          className={`segmented-item ${tab === p ? "on" : ""}`}
                        >
                          <span className="truncate">{pageName[p]}</span>
                        </Link>
                      ))}
                    </div>
                  ) : null;
                })()}
                {tab === "members" && <MembersTab d={d} id={id} />}
                {tab === "schedule" && <ScheduleTab d={d} />}
                {tab === "statement" && <StatementTab id={id} />}
                {tab === "book" && <BookTab id={id} />}
                {tab === "turns" && <TurnsTab d={d} id={id} reload={detail.reload} />}
                {tab === "cash" && <CashTab d={d} id={id} reload={detail.reload} />}
                {tab === "messages" && <MessagesTab d={d} id={id} />}
                {tab === "disputes" && <DisputesTab d={d} id={id} />}
                {tab === "settings" && <SettingsTab d={d} id={id} reload={detail.reload} />}
              </div>
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

function CircleTabs({
  label,
  groups,
  current,
  id,
}: { label: string; groups: [string, string[]][]; current: string; id: string }) {
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: run when the open tab changes
  useEffect(() => {
    const el = nav.current;
    const open = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && open) {
      // the open tab's word starts exactly at the page edge, so nothing is ever cut on the left; the rest fades out on the right.
      // Near the end of the row a short blank tail gives it the room to get there.
      const tail = el.querySelector<HTMLElement>("[data-tail]");
      if (tail) tail.style.width = "0px";
      const x = open.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      if (x + open.offsetWidth <= el.clientWidth - 56) el.scrollLeft = 0;
      else {
        const room = el.scrollWidth - el.clientWidth;
        if (tail && x - 4 > room) tail.style.width = `${x - 4 - room}px`;
        el.scrollLeft = x - 4;
      }
    }
  }, [pathname]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      className="no-bar -mx-4 flex overflow-x-auto border-line border-t px-4 [mask-image:linear-gradient(to_right,transparent,#000_16px,#000_calc(100%-56px),transparent)] md:mx-0 md:px-0 md:[mask-image:none]"
    >
      {groups.map(([name, pages]) => {
        const open = pages.includes(current);
        const first = pages[0] ?? "";
        return (
          <Link
            key={name}
            to={`/circles/${id}${first ? `/${first}` : ""}`}
            aria-current={open ? "page" : undefined}
            className={`flex min-h-11 items-center whitespace-nowrap border-b-2 px-3.5 font-medium text-[14px] transition-colors first:pl-0 md:px-4 md:first:pl-0 ${
              open ? "border-hot font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {name}
          </Link>
        );
      })}
      <span aria-hidden data-tail className="shrink-0" />
    </nav>
  );
}

/** A polite nudge to someone who hasn't paid, near the due date. Once per person, per cycle. */
function RemindButton({ m, circleId, reload }: { m: MemberDto; circleId: string; reload: () => Promise<void> }) {
  const { t } = useLang();
  const [sent, setSent] = useState(m.remindedByMe);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (sent) return <span className="text-[13px] text-muted">{t("Reminded")}</span>;
  const send = () => {
    setBusy(true);
    setError("");
    api
      .post(`/circles/${circleId}/nudge`, { userId: m.userId })
      .then(async () => {
        setSent(true);
        await reload();
      })
      .catch((e) => setError(t(errorText(e))))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Button kind="line" size="s" disabled={busy} onClick={send} aria-label={t("Remind {name}", { name: m.name })}>
        {t("Remind")}
      </Button>
      {error && (
        <span role="alert" className="w-full text-right text-[13px] text-hot">
          {error}
        </span>
      )}
    </>
  );
}

/** A finished circle isn't the end: the same people, one more round. */
function RunAgain({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const nav = useNavigate();
  const [startsOn, setStartsOn] = useState(dayPlus(todayInLagos(), 7));
  const f = useSubmit();
  const a = d.again;
  if (a && (a.joined || d.circle.canManage)) {
    return (
      <LinkButton to={`/circles/${a.circleId}`} kind="hot" size="l" className="mt-6">
        {t("Open the next round")} <Icon name="arrow" />
      </LinkButton>
    );
  }
  if (a?.inviteToken) {
    return (
      <div className="mt-6">
        <p className="text-[16px]">
          {t("{name} has started a new round. You're not in until you say so.", { name: a.ownerName })}
        </p>
        <LinkButton to={`/invites/${a.inviteToken}`} kind="hot" size="l" className="mt-3">
          {t("See the new round")} <Icon name="arrow" />
        </LinkButton>
      </div>
    );
  }
  if (!d.circle.canManage) {
    return (
      <p className="mt-6 text-[15px] text-ink-2">
        {t("Want another round? {name} can start it from here.", { name: d.circle.ownerName })}
      </p>
    );
  }
  const go = () =>
    void f.run(async () => {
      const r = await api.post<{ id: string }>(`/circles/${d.circle.id}/again`, { startsOn });
      nav(`/circles/${r.id}`);
    });
  return (
    <div className="paper mt-6 max-w-[440px] p-4 md:p-5">
      <h3 className="text-[17px]">{t("Run it again")}</h3>
      <p className="mt-1 text-[14px] text-ink-2">
        {t("Same rules, same amount. Everyone from this round is told, and joins with one tap.")}
      </p>
      <div className="mt-3">
        <DateField
          label={t("First payment due")}
          min={todayInLagos()}
          value={startsOn}
          onChange={setStartsOn}
          error={f.fields.startsOn}
        />
      </div>
      {f.error && (
        <div className="mt-2">
          <Notice tone="hot">{f.error}</Notice>
        </div>
      )}
      <Button kind="hot" className="mt-3 w-full" disabled={f.busy} onClick={go}>
        {t("Start the next round")}
      </Button>
    </div>
  );
}

function Overview({ d, id, reload }: { d: CircleDetailDto; id: string; reload: () => Promise<void> }) {
  const { t } = useLang();
  const me = useMe();
  const [sheet, setSheet] = useState(false);
  const [debt, setDebt] = useState<{ cycleId: string; amount: number } | null>(null);
  const cur = d.current;
  const names = ringNames(d.members.map((m) => m.name));
  const payDebt = (cycleId: string, amount: number) => setDebt({ cycleId, amount });
  const debtSheet = debt && (
    <PayDebtSheet
      circleName={d.circle.name}
      circleId={d.circle.id}
      cycleId={debt.cycleId}
      amountMinor={debt.amount}
      onClose={() => setDebt(null)}
    />
  );

  if (!cur) {
    return (
      <>
        <Cover>
          <div className="grid items-center gap-6 border-line border-t py-6 md:py-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:gap-12">
            <div>
              <p className="display text-[21px] md:text-[25px]">{t("Everyone has received their pot.")}</p>
              <p className="mt-4 text-[14px]">
                {t("Collected so far")}: <b className="num font-bold">{naira(d.circle.poolBalanceMinor)}</b>
              </p>
              <Link
                to={`/circles/${id}/statement`}
                className="mt-1.5 inline-block font-semibold text-[13.5px] underline underline-offset-4"
              >
                {t("See every kobo")}
              </Link>
              <RunAgain d={d} />
            </div>
            <div className="cover-pod px-4 py-4 md:px-5 md:py-5">
              <SealedRing seed={d.circle.id}>
                <NameRing names={names} label={t("Every name is solid. This circle is finished.")}>
                  <Art name="trophy" size={64} className="mx-auto mb-1" />
                  <p className="tiny-caps text-muted">{t("Finished")}</p>
                  <div className="mt-2">
                    <Stamp size="m">DONE</Stamp>
                  </div>
                </NameRing>
              </SealedRing>
            </div>
          </div>
        </Cover>
        <div className="mx-auto mt-5 max-w-[1240px] md:mt-6">
          <ProtectionPanel d={d} onPay={payDebt} />
        </div>
        {debtSheet}
      </>
    );
  }

  const masked = useAmountsHidden();
  const unpaid = d.members.flatMap((m, i) => (m.status === "paid" ? [] : [i]));
  const iOwe = cur.myStatus !== "paid";
  const everyonePaid = unpaid.length === 0;
  const iReceive = cur.recipientId === me.id;
  const days = daysUntil(cur.dueOn);
  const myTurn = d.cycles.find((y) => y.recipientId === me.id && y.status !== "paid_out");
  const canRemind = (m: MemberDto) => !m.isMe && m.status !== "paid" && cur.status === "open" && days <= 3;
  return (
    <>
      <div className="mx-auto mt-3.5 grid max-w-[1240px] items-stretch gap-3.5 md:mt-5 md:gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,420px)] lg:gap-5">
        {iOwe ? (
          <div className="paper flex flex-col p-5 md:p-7">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow">
                  <span aria-hidden />
                  {t("Cycle {a} of {b}", { a: cur.number, b: d.cycles.length })}
                </span>
                <MaskToggle />
              </div>
              <p className="mt-5 font-medium text-[13px] text-muted">{t("You owe")}</p>
              <p className="amount mt-1.5 text-[34px] text-ink md:text-[40px]">
                {masked ? "₦ ••••••" : naira(d.circle.contributionMinor)}
              </p>
              <p className="mt-2 text-[15px] text-ink-2">
                {(unpaid.length === 1
                  ? t("Your name is the only one *missing.*")
                  : t("Your name is still *missing.*")
                ).replace(/\*/g, "")}
              </p>
              <ProgressBar
                className="mt-5"
                total={cur.memberCount}
                done={cur.paidCount}
                label={t("{a} of {b} paid", { a: cur.paidCount, b: cur.memberCount })}
              />
              <p className="mt-2 text-[13px] text-ink-2">
                {t("{a} of {b} paid", { a: cur.paidCount, b: cur.memberCount })} ·{" "}
                {iReceive ? t("You receive") : t("{name} receives", { name: firstName(cur.recipientName) })}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                {d.circle.moneyMode === "cash" ? (
                  <LinkButton to={`/circles/${id}/cash`} kind="ink" size="l" className="w-full sm:w-auto sm:px-7">
                    {t("Record your cash")}
                  </LinkButton>
                ) : (
                  <Button kind="ink" size="l" className="w-full sm:w-auto sm:px-7" onClick={() => setSheet(true)}>
                    {t("Pay {amount}", { amount: naira(d.circle.contributionMinor) })}
                  </Button>
                )}
                <ReadAloud
                  text={t("You owe {amount} to {circle}. It is due on {date}.", {
                    amount: naira(d.circle.contributionMinor),
                    circle: d.circle.name,
                    date: dayFull(cur.dueOn),
                  })}
                />
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-line border-t pt-3.5">
              <p className={`text-[13px] ${days < 0 ? "font-bold text-hot" : "text-muted"}`}>
                {days < 0
                  ? t("{n} days late. {name} is waiting.", { n: -days, name: firstName(cur.recipientName) })
                  : t("Due {date}", { date: dayLong(cur.dueOn) })}
              </p>
              {d.circle.moneyMode === "online" && (
                <Link
                  to={`/circles/${id}/disputes`}
                  className="font-medium text-[12.5px] text-ink-2 underline-offset-4 hover:text-ink hover:underline"
                >
                  {t("I paid but it doesn't show")}
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className={`paper flex flex-col p-5 md:p-7 ${everyonePaid ? "justify-center" : ""}`}>
            {everyonePaid ? (
              <EveryonePaid d={d} iReceive={iReceive} hasAccount={!!me.payoutAccount} />
            ) : (
              <PaidWaiting d={d} id={id} reload={reload} canRemind={canRemind} />
            )}
          </div>
        )}

        <div className="paper flex items-center justify-center px-4 py-5 md:px-6 md:py-6">
          <SealedRing seed={d.circle.id}>
            <NameRing
              names={names}
              unpaid={unpaid}
              label={t("{a} of {b} have paid. Names not yet paid are shown as an outline.", {
                a: cur.paidCount,
                b: cur.memberCount,
              })}
            >
              <p className="tiny-caps text-muted">
                {iReceive ? t("You receive") : t("{name} receives", { name: firstName(cur.recipientName) })}
              </p>
              <p className="display my-1.5 text-[length:min(10cqi,48px)]">
                {masked ? "₦ ••••••" : naira(cur.potMinor)}
              </p>
              <p className="tiny-caps text-muted">{t("Cycle {a} of {b}", { a: cur.number, b: d.cycles.length })}</p>
            </NameRing>
          </SealedRing>
        </div>
      </div>
      {myTurn && !(iReceive && everyonePaid) && (
        <div className="mx-auto mt-5 max-w-[1240px] md:mt-6">
          <PotBand
            circle={d.circle.name}
            date={myTurn.dueOn}
            potMinor={d.circle.contributionMinor * d.members.length}
            moneyMode={d.circle.moneyMode}
          />
        </div>
      )}
      <div className="mx-auto mt-5 grid max-w-[1240px] items-start gap-4 md:mt-6 lg:grid-cols-[1.5fr_1fr] lg:gap-5">
        <Paper
          title={t("Members")}
          right={
            <span className="text-[12.5px] text-muted">
              {t("{a} of {b}", { a: cur.paidCount, b: cur.memberCount })}
            </span>
          }
        >
          <ol>
            {d.members.map((m, i) => (
              <li
                key={m.userId}
                className="grid min-h-[60px] grid-cols-[42px_minmax(0,1fr)_auto] items-center gap-x-3 border-line border-b px-4 py-2.5 last:border-b-0 md:px-5"
              >
                <span className="relative" title={t("Turn {n}", { n: m.position })}>
                  <Avatar name={m.name} size={38} />
                  <span
                    aria-hidden
                    className="num absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-[#334155] font-semibold text-[10px] text-white ring-2 ring-card"
                  >
                    {m.position}
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-[14.5px]">
                    <Link
                      to={`/people/${id}/${m.userId}`}
                      className="underline-offset-4 hover:text-hot hover:underline"
                    >
                      {m.name}
                    </Link>
                    {m.isMe && <span className="font-normal text-muted"> ({t("you")})</span>}
                    {m.userId === cur.recipientId && (
                      <span className="tiny-caps ml-2 font-semibold text-muted">{t("Receives")}</span>
                    )}
                  </span>
                  <span className="block text-[12.5px] text-muted">
                    {m.paidAt ? moment(m.paidAt) : m.status === "pending" ? t("Payment under way") : t("Not paid yet")}
                  </span>
                </span>
                {m.status === "paid" ? (
                  <Stamp r={stampLean(i)}>PAID</Stamp>
                ) : (
                  <span className="flex flex-wrap items-center justify-end gap-2">
                    {canRemind(m) && <RemindButton m={m} circleId={id} reload={reload} />}
                    <Badge tone={m.overdue ? "danger" : m.isMe ? "warn" : "none"}>
                      {m.overdue ? t("Late") : m.isMe ? t("You owe") : t("Not yet")}
                    </Badge>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </Paper>
        <div className="grid gap-4 lg:gap-5">
          <Paper
            title={t("Circle rules")}
            right={
              <Link
                to={`/circles/${id}/statement`}
                className="font-semibold text-[13px] text-ink-2 underline underline-offset-4 hover:text-hot"
              >
                {t("See every kobo")}
              </Link>
            }
          >
            <div className="flex items-center justify-between gap-3 border-line border-b px-4 py-3.5 md:px-5">
              <div>
                <p className="tiny-caps text-muted">{t("Collected so far")}</p>
                <p className="display mt-1 text-[22px] text-ink tracking-[-0.03em]">
                  {naira(d.circle.poolBalanceMinor)}
                </p>
              </div>
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-brand-tint text-hot"
              >
                <Icon name="bank" size={16} />
              </span>
            </div>
            <dl className="divide-y divide-line px-4 text-[13px] md:px-5">
              {[
                [
                  t("Contribution"),
                  `${naira(d.circle.contributionMinor)} / ${d.circle.frequency === "weekly" ? t("wk") : t("mo")}`,
                ],
                [t("Days of grace"), String(d.circle.graceDays)],
                [
                  t("Held back from early pots"),
                  d.circle.holdbackPct ? t("Up to {pct}%", { pct: d.circle.holdbackPct }) : t("Nothing"),
                ],
                [t("Owner"), d.circle.ownerName],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </Paper>
          <Paper className="px-4 py-4 md:px-5 [&_details]:border-t-0 [&_details]:pt-0">
            <ProtectionPanel d={d} onPay={payDebt} />
          </Paper>
        </div>
      </div>
      {sheet && <PaySheet d={d} onClose={() => setSheet(false)} />}
      {debtSheet}
    </>
  );
}

/** You've paid and others haven't: your payment, the circle's progress, who is still to pay, and what's next. */
function PaidWaiting({
  d,
  id,
  reload,
  canRemind,
}: { d: CircleDetailDto; id: string; reload: () => Promise<void>; canRemind: (m: MemberDto) => boolean }) {
  const { t } = useLang();
  const me = useMe();
  const masked = useAmountsHidden();
  const cur = d.current!;
  const mine = d.members.find((m) => m.isMe);
  const waiting = d.members.filter((m) => m.status !== "paid");
  const days = daysUntil(cur.dueOn);
  const money = (m: number) => (masked ? "₦ ••••••" : naira(m));
  const iReceive = cur.recipientId === me.id;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">
          <span aria-hidden />
          {t("Cycle {a} of {b}", { a: cur.number, b: d.cycles.length })}
        </span>
        <MaskToggle />
      </div>
      <div className="mt-5 flex items-center gap-3.5">
        <span aria-hidden className="receipt-check shrink-0">
          <Icon name="check" size={19} />
        </span>
        <div className="min-w-0">
          <h2 className="display text-[22px] md:text-[26px]">{t("You've paid")}</h2>
          <p className="text-[13.5px] text-muted">
            {mine?.paidAt
              ? t("{amount} on {date}", { amount: money(d.circle.contributionMinor), date: moment(mine.paidAt) })
              : money(d.circle.contributionMinor)}
          </p>
        </div>
      </div>
      <ProgressBar
        className="mt-6"
        total={cur.memberCount}
        done={cur.paidCount}
        label={t("{a} of {b} paid", { a: cur.paidCount, b: cur.memberCount })}
      />
      <p className="mt-2 text-[13px] text-ink-2">
        {t("{a} of {b} paid", { a: cur.paidCount, b: cur.memberCount })} ·{" "}
        {iReceive
          ? t("You receive {pot}", { pot: money(cur.potMinor) })
          : t("{name} receives {pot}", { name: firstName(cur.recipientName), pot: money(cur.potMinor) })}
      </p>
      <p className="tiny-caps mt-6 text-muted">{t("Still to pay")}</p>
      <ul className="mt-1.5 divide-y divide-line border-line border-y">
        {waiting.slice(0, 3).map((m) => (
          <li key={m.userId} className="flex min-h-[50px] items-center gap-3 py-2">
            <Avatar name={m.name} size={30} />
            <span className="min-w-0 flex-1 truncate font-medium text-[14px]">{m.name}</span>
            {canRemind(m) && <RemindButton m={m} circleId={id} reload={reload} />}
            <Badge tone={m.overdue ? "danger" : "none"}>{m.overdue ? t("Late") : t("Not yet")}</Badge>
          </li>
        ))}
      </ul>
      {waiting.length > 3 && (
        <p className="mt-2 text-[12.5px] text-muted">{t("and {n} more", { n: waiting.length - 3 })}</p>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2.5 pt-5">
        <p className={`text-[13px] ${days < 0 ? "font-semibold text-hot" : "text-muted"}`}>
          {days < 0
            ? t("{n} days late. {name} is waiting.", { n: -days, name: firstName(cur.recipientName) })
            : days === 0
              ? t("Due today")
              : t("Due {date}", { date: dayLong(cur.dueOn) })}
        </p>
        <Link
          to="/payments"
          className="font-medium text-[12.5px] text-ink-2 underline-offset-4 hover:text-ink hover:underline"
        >
          {t("Your receipt")}
        </Link>
      </div>
    </div>
  );
}

/** Everyone's in: either the pot is moving, it's waiting for an account, or a transfer failed and will retry. */
function EveryonePaid({ d, iReceive, hasAccount }: { d: CircleDetailDto; iReceive: boolean; hasAccount: boolean }) {
  const { t } = useLang();
  const cur = d.current!;
  if (cur.status === "paying")
    return (
      <h2 className="display text-[24px] md:text-[28px]">
        {iReceive
          ? t("Everyone has paid. {pot} is on its way to you.", { pot: naira(cur.potMinor) })
          : t("Everyone has paid. {pot} is on its way to {name}.", {
              pot: naira(cur.potMinor),
              name: firstName(cur.recipientName),
            })}
      </h2>
    );
  if (iReceive && !hasAccount) {
    return (
      <div>
        <span className="grid size-10 place-items-center rounded-[10px] bg-warn-tint text-warn">
          <Icon name="bank" />
        </span>
        <h2 className="mt-3 text-[24px]">
          {t("Add your bank account to receive {pot}", { pot: naira(cur.potMinor) })}
        </h2>
        <p className="mt-1 text-[15px] text-ink-2">
          {t("It's your turn. We'll send it as soon as your account is added.")}
        </p>
        <LinkButton to="/settings?tab=Payout+account" kind="hot" className="mt-3">
          {t("Add account")}
        </LinkButton>
      </div>
    );
  }
  return (
    <div>
      <span className="grid size-10 place-items-center rounded-[10px] bg-warn-tint text-warn">
        <Icon name="alert" />
      </span>
      <h2 className="mt-3 text-[24px]">{t("Everyone has paid. The pot is waiting to go.")}</h2>
      <p className="mt-1 text-[15px] text-ink-2">
        {t("The money is safely in the pool, and Ajo keeps trying automatically. Nothing is lost.")}
      </p>
    </div>
  );
}

function PaySheet({ d, onClose }: { d: CircleDetailDto; onClose: () => void }) {
  const { t } = useLang();
  const me = useMe();
  const cur = d.current!;
  const [autopay, setAutopay] = useState(d.circle.myAutopay);
  const [method, setMethod] = useState<PayMethod>("bank_transfer");
  const pay = usePayCheckout(cur.id, d.circle.id);
  const iReceive = cur.recipientId === me.id;
  const total = d.circle.contributionMinor + paymentFeeMinor(d.circle.contributionMinor);
  const title = t("Pay {circle}", { circle: d.circle.name });
  return createPortal(
    <Dialog
      label={title}
      onClose={onClose}
      className="flex items-end justify-end bg-ink/60 md:items-stretch"
      panelClass="paper sheet flex max-h-[92svh] w-full flex-col overflow-y-auto md:max-h-none md:w-[440px] md:rounded-none md:border-y-0 md:border-r-0"
    >
      <div className="paper-head relative shrink-0 px-5 pt-4 pb-5 md:px-6 md:pt-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="truncate font-semibold text-[15px]">{title}</h2>
          <button
            type="button"
            aria-label={t("Close")}
            onClick={onClose}
            className="-mr-2 grid size-9 shrink-0 place-items-center rounded-[5px] text-muted hover:bg-sunk hover:text-ink"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        <p className="tiny-caps mt-4 text-muted">{t("You pay")}</p>
        <p className="display mt-1 text-[30px] md:text-[34px]">{naira(total)}</p>
        <p className="mt-1.5 text-[13.5px] text-ink-2">
          {t("Cycle {a} of {b}", { a: cur.number, b: d.cycles.length })} ·{" "}
          {t("Due {date}", { date: dayLong(cur.dueOn) })}
        </p>
      </div>
      <div className="flex-1 px-5 pb-5 md:px-6">
        <p className="pay-goes mt-4">
          <span aria-hidden className="pay-goes-icon">
            <Icon name="arrow" size={15} />
          </span>
          {iReceive
            ? t("This pot comes to you when the cycle closes.")
            : t("Goes to {name} when the cycle closes.", { name: firstName(cur.recipientName) })}
        </p>
        <div className="mt-5">
          <PayMethodCards value={method} onChange={setMethod} locked={pay.closed} />
        </div>
        {method === "card" && !pay.closed && <AutopayChoice on={autopay} onChange={setAutopay} />}
        <FeeLines amountMinor={d.circle.contributionMinor} />
        <PaySteps method={method} />
        {pay.closed && (
          <div className="mt-4">
            <Notice>
              {t(
                "You closed Paystack before it finished. If you sent money, it will show here once Paystack confirms it.",
              )}
            </Notice>
          </div>
        )}
        {pay.error && (
          <div className="mt-4">
            <Notice tone="hot">{pay.error}</Notice>
          </div>
        )}
      </div>
      <div className="sticky bottom-0 border-line border-t bg-white p-4 md:px-6">
        <PayButton
          busy={pay.busy}
          amountMinor={total}
          again={pay.closed}
          onClick={() => pay.go({ autopay: method === "card" && autopay, method })}
        />
      </div>
    </Dialog>,
    document.body,
  );
}

const POLL_MS = 2000;
const POLL_LIMIT_MS = 30_000;
/** Polls that also ask Paystack directly (at about 0, 6 and 16 seconds); the rest only read what Ajo knows. */
const ASK_PAYSTACK_ON = new Set([0, 3, 8]);

/** Back from paying. The pop-up or the redirect proves nothing: this shows only what the server has confirmed. */
export function PaymentReturn() {
  const { t } = useLang();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const reference = params.get("reference") ?? params.get("trxref") ?? "";
  const [state, setState] = useState<PaymentStatusDto | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [error, setError] = useState(false);

  const poll = useCallback(
    async (ask: boolean) => {
      try {
        const path = `/payments/${encodeURIComponent(reference)}`;
        const s = ask ? await api.post<PaymentStatusDto>(`${path}/check`, {}) : await api.get<PaymentStatusDto>(path);
        setState(s);
        setError(false);
        return s.status !== "pending";
      } catch {
        setError(true);
        return false;
      }
    },
    [reference],
  );

  useEffect(() => {
    if (!reference) return;
    const started = Date.now();
    let stop = false;
    let n = 0;
    const tick = async () => {
      if (stop) return;
      if (await poll(ASK_PAYSTACK_ON.has(n++))) return;
      if (Date.now() - started > POLL_LIMIT_MS) return setTimedOut(true);
      setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [reference, poll]);

  if (state?.status === "paid") return <PaidReceipt id={id} state={state} />;
  if (state?.status === "failed") {
    return (
      <div role="alert" className="rise desk paper mx-auto max-w-[640px] p-6 md:p-8">
        <span className="grid size-10 place-items-center rounded-[10px] bg-hot-tint text-hot">
          <Icon name="alert" />
        </span>
        <h1 className="mt-3 text-[28px]">{t("Your payment didn't go through")}</h1>
        <p className="mt-1 text-[15px] text-ink-2">{t("You weren't charged. Try again, or use a different card.")}</p>
        <LinkButton to={`/circles/${id}`} kind="ink" className="mt-4">
          {t("Try again")}
        </LinkButton>
      </div>
    );
  }
  return (
    <div role="status" className="rise desk paper mx-auto max-w-[640px] p-6 md:p-8">
      <span className="grid size-10 place-items-center rounded-[10px] bg-warn-tint text-warn">
        {!timedOut && <Spinner />}
      </span>
      <h1 className="mt-3 text-[28px]">{timedOut ? t("Still confirming") : t("Confirming with Paystack")}</h1>
      <p className="mt-1 text-[15px] text-ink-2">
        {t("If you paid, it will show here shortly. You won't be charged twice.")}
      </p>
      {error && (
        <p className="mt-2 text-[14px] text-muted">
          {t("We can't reach Ajo right now. Check your connection and try again.")}
        </p>
      )}
      {timedOut && (
        <LinkButton to={`/circles/${id}`} kind="line" className="mt-4">
          {t("Back to the circle")}
        </LinkButton>
      )}
    </div>
  );
}

/** The receipt, straight after paying: what was paid, the proof anyone can check, and where the pot goes next. */
function PaidReceipt({ id, state }: { id: string; state: PaymentStatusDto }) {
  const { t } = useLang();
  const detail = useQuery<CircleDetailDto>(`/circles/${id}`);
  const receipt = useQuery<ReceiptDto>(`/payments/${encodeURIComponent(state.reference)}/receipt`);
  const [copied, setCopied] = useState(false);
  const d = detail.data;
  const r = receipt.data;
  const cycle = d?.cycles.find((c) => c.number === state.number) ?? null;
  const copy = () => void navigator.clipboard?.writeText(state.reference).then(() => setCopied(true));
  const rows: [string, ReactNode][] = [
    [t("Circle"), d?.circle.name ?? r?.circle ?? "…"],
    [t("Cycle"), d ? t("{a} of {b}", { a: state.number, b: d.cycles.length }) : String(state.number)],
    [t("Paid on"), r ? `${dayLong(lagosDay(r.at))}, ${clock(r.at)}` : "…"],
    [
      t("Reference"),
      <span key="ref" className="inline-flex items-center gap-1.5">
        <span className="num break-all">{state.reference}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={t("Copy reference")}
          className="grid size-8 shrink-0 place-items-center rounded-[8px] text-muted hover:bg-sunk hover:text-ink"
        >
          <Icon name={copied ? "check" : "copy"} size={14} />
        </button>
      </span>,
    ],
  ];
  return (
    <div className="rise desk">
      <div className="mx-auto grid max-w-[1080px] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:gap-6">
        <section className="paper overflow-hidden">
          <div className="receipt-top px-5 pt-6 pb-6 md:px-8 md:pt-8">
            <span aria-hidden className="receipt-check">
              <Icon name="check" size={20} />
            </span>
            <h1 role="status" className="display mt-4 text-[28px] md:text-[34px]">
              {t("Payment confirmed.")}
            </h1>
            <p className="mt-2 text-[15px] text-ink-2 leading-relaxed">
              {t("Paystack confirmed it, and it's written in the circle's record.")}
            </p>
            <p className="display mt-5 text-[38px] tracking-[-0.03em] md:text-[44px]">{naira(state.amountMinor)}</p>
          </div>
          <dl className="divide-y divide-line border-line border-t px-5 text-[14px] md:px-8">
            {rows.map(([k, v]) => (
              <div key={k} className="flex min-h-12 items-center justify-between gap-4 py-2">
                <dt className="shrink-0 text-muted">{k}</dt>
                <dd className="min-w-0 text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="px-5 pb-2 md:px-8">
            <ReceiptProof reference={state.reference} />
          </div>
          <div className="flex flex-wrap gap-2.5 px-5 pt-3 pb-6 md:px-8 md:pb-8">
            <LinkButton to={`/circles/${id}`} kind="ink" size="l" className="flex-1 sm:flex-none sm:px-8">
              {t("Back to the circle")}
            </LinkButton>
            <LinkButton to="/payments" kind="line" size="l" className="flex-1 sm:flex-none sm:px-8">
              {t("All your payments")}
            </LinkButton>
          </div>
        </section>
        <aside className="grid content-start gap-4 lg:gap-6">
          <Paper title={t("What happens next")}>
            {d && cycle ? (
              <PotTracker d={d} cycle={cycle} amountMinor={state.amountMinor} paidAt={r?.at ?? null} />
            ) : (
              <div className="p-4 md:p-5">
                <Loading rows={3} />
              </div>
            )}
          </Paper>
          {d && (
            <div className="cover-pod hidden px-4 py-4 md:px-5 md:py-5 lg:block">
              <SealedRing seed={d.circle.id}>
                <NameRing
                  names={ringNames(d.members.map((m) => m.name))}
                  unpaid={d.members.flatMap((m, i) => (m.status === "paid" ? [] : [i]))}
                  label={t("Your name is solid now. Your payment is confirmed.")}
                >
                  <p className="tiny-caps text-muted">{t("Cycle {n}", { n: state.number })}</p>
                  <p className="display my-2 text-[length:min(10.5cqi,56px)]">{naira(state.amountMinor)}</p>
                  <Stamp size="m">PAID</Stamp>
                </NameRing>
              </SealedRing>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

type Step = { state: "done" | "now" | "next"; title: string; sub: string };

/** Where this cycle's money goes after you pay: you, everyone else, then the pot to whoever's turn it is. */
function PotTracker({
  d,
  cycle,
  amountMinor,
  paidAt,
}: { d: CircleDetailDto; cycle: CircleDetailDto["cycles"][number]; amountMinor: number; paidAt: string | null }) {
  const { t } = useLang();
  const me = useMe();
  const live = d.current?.number === cycle.number ? d.current : null;
  const members = live?.memberCount ?? d.members.length;
  // a cycle that has moved on had everyone in, or was closed by the circle's rules
  const paid = live ? live.paidCount : members;
  const pot = naira(live?.potMinor ?? d.circle.contributionMinor * members);
  const mine = cycle.recipientId === me.id;
  const name = firstName(cycle.recipientName);
  const steps: Step[] = [
    {
      state: "done",
      title: t("You paid {amount}", { amount: naira(amountMinor) }),
      sub: paidAt ? `${dayLong(lagosDay(paidAt))}, ${clock(paidAt)}` : t("Confirmed by Paystack."),
    },
    paid >= members
      ? { state: "done", title: t("Everyone has paid"), sub: t("{a} of {b} members", { a: members, b: members }) }
      : {
          state: "now",
          title: t("{a} of {b} have paid", { a: paid, b: members }),
          sub: t("The rest are due {date}.", { date: dayLong(cycle.dueOn) }),
        },
    cycle.status === "paid_out"
      ? {
          state: "done",
          title: mine ? t("You received {pot}", { pot }) : t("{name} received {pot}", { name, pot }),
          sub: cycle.paidOutAt ? dayLong(lagosDay(cycle.paidOutAt)) : "",
        }
      : cycle.status === "paying"
        ? {
            state: "now",
            title: mine ? t("{pot} is on its way to you", { pot }) : t("{pot} is on its way to {name}", { name, pot }),
            sub: mine ? t("Ajo is sending it to your bank account.") : t("Ajo is sending it to their bank account."),
          }
        : {
            state: "next",
            title: mine ? t("You receive {pot}", { pot }) : t("{name} receives {pot}", { name, pot }),
            sub: t("Once the cycle closes."),
          },
  ];
  const said = { done: t("Done"), now: t("In progress"), next: t("Next") };
  return (
    <ol className="tracker px-4 py-4 md:px-5 md:py-5">
      {steps.map((s) => (
        <li key={s.title} className={`tracker-step ${s.state}`}>
          <span aria-hidden className="tracker-dot">
            {s.state === "done" && <Icon name="check" size={13} />}
          </span>
          <div className="min-w-0 pb-5">
            <p className="font-semibold text-[14.5px] text-ink">
              {s.title}
              <span className="sr-only"> ({said[s.state]})</span>
            </p>
            {s.sub && <p className="mt-0.5 text-[13px] text-ink-2">{s.sub}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** What the circle can see about someone: a checked identity, autopay, and a record only if they said yes. */
function TrustChips({ m }: { m: MemberDto }) {
  const { t } = useLang();
  const total = m.record ? m.record.onTime + m.record.late : 0;
  return (
    <span className="flex flex-wrap gap-1.5">
      {m.verified && (
        <span className="trust-chip on">
          <Icon name="check" size={12} />
          {t("Identity checked")}
        </span>
      )}
      {m.autopay && <span className="trust-chip">{t("Autopay")}</span>}
      {m.record ? (
        <span className="trust-chip">
          {m.record.missed
            ? t("{a} of {b} on time, {c} missed", { a: m.record.onTime, b: total, c: m.record.missed })
            : t("{a} of {b} on time", { a: m.record.onTime, b: total })}
        </span>
      ) : (
        !m.verified && !m.autopay && <span className="text-[12.5px] text-muted">{t("Nothing shared yet")}</span>
      )}
    </span>
  );
}

/** Your own yes to the circle seeing your record. Off until you turn it on; off again any time. */
function ShowRecordCard({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const mine = d.members.find((m) => m.isMe);
  const [on, setOn] = useState(!!mine?.record);
  const [error, setError] = useState("");
  const change = (next: boolean) => {
    setOn(next);
    setError("");
    void api.put(`/circles/${d.circle.id}/show-record`, { on: next }).catch((e) => {
      setOn(!next);
      setError(t(errorText(e)));
    });
  };
  return (
    <Card className="py-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-semibold text-[14px] text-ink">{t("Show my payment record to this circle")}</p>
          <p className="mt-0.5 text-[13px] text-ink-2 leading-snug">
            {t("Members see how many payments you've made on time, late or missed, across your circles. Nothing else.")}
          </p>
        </div>
        <Toggle label={t("Show my payment record to this circle")} on={on} onChange={change} />
      </div>
      {error && <Notice tone="hot">{error}</Notice>}
    </Card>
  );
}

/** Before the start: the owner's rule for early turns, and who holding one is ready for it. */
function EarlyTurnsCard({ d, reload }: { d: CircleDetailDto; reload: () => Promise<void> }) {
  const { t } = useLang();
  const c = d.circle;
  const [error, setError] = useState("");
  const early = earlyTurnCount(Math.max(d.members.length, 2));
  const holders = [...d.members].sort((a, b) => a.position - b.position).slice(0, early);
  const change = (on: boolean) => {
    setError("");
    void api
      .put(`/circles/${c.id}/early-turns`, { on })
      .then(reload)
      .catch((e) => setError(t(errorText(e))));
  };
  return (
    <Card className="py-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-semibold text-[14px] text-ink">{t("Early turns need trust")}</p>
          <p className="mt-0.5 text-[13px] text-ink-2 leading-snug">
            {t(
              "The first half collect before they've paid in. Those turns go only to members with a checked identity who pay by autopay.",
            )}
          </p>
        </div>
        {c.canManage && <Toggle label={t("Early turns need trust")} on={c.earlyTurnCheck} onChange={change} />}
      </div>
      {c.earlyTurnCheck && (
        <ul className="mt-3 divide-y divide-line border-line border-t">
          {holders.map((m) => {
            const ready = m.verified && m.autopay;
            return (
              <li key={m.userId} className="flex min-h-12 items-center justify-between gap-3 py-2 text-[14px]">
                <span className="min-w-0 truncate">
                  {t("Turn {n}", { n: m.position })} · <b className="font-semibold">{m.name}</b>
                </span>
                <span className={`trust-chip ${ready ? "on" : "warn"}`}>
                  {ready
                    ? t("Ready")
                    : !m.verified && !m.autopay
                      ? t("Needs identity check and autopay")
                      : !m.verified
                        ? t("Needs identity check")
                        : t("Needs autopay")}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {c.earlyTurnCheck && holders.some((m) => m.isMe && !(m.verified && m.autopay)) && (
        <p className="mt-3 text-[13px] text-ink-2">
          {t("To keep an early turn, check your identity in Settings and turn on autopay for this circle.")}{" "}
          <Link to="/settings?tab=Security" className="font-semibold text-hot underline underline-offset-4">
            {t("Open Settings")}
          </Link>
        </p>
      )}
      {error && <Notice tone="hot">{error}</Notice>}
    </Card>
  );
}

function MembersTab({ d, id }: { d: CircleDetailDto; id: string }) {
  const { t } = useLang();
  return (
    <Card>
      <CardHead title={t("Members")} sub={t("{a} of {b} joined", { a: d.members.length, b: d.circle.maxMembers })} />
      <Scroll>
        <table className="ledger w-full text-[14px]">
          <thead>
            <tr className="border-line border-b">
              <th className={th}>{t("Member")}</th>
              <th className={th}>{t("Turn")}</th>
              <th className={th}>{t("This cycle")}</th>
              <th className={th}>{t("Received")}</th>
              <th className={th}>{t("Paid on time")}</th>
              <th className={th}>{t("Trust")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {d.members.map((m) => (
              <tr key={m.userId}>
                <td className={td} data-c="lead">
                  <Link
                    to={`/people/${id}/${m.userId}`}
                    className="flex items-center gap-2.5 underline-offset-4 hover:text-hot hover:underline"
                  >
                    <Avatar name={m.name} photoOf={m.hasPhoto ? m.userId : null} />
                    {m.name}
                  </Link>
                </td>
                <td className={`${td} num`} data-c="sub" data-label={t("Turn")}>
                  {m.position}
                </td>
                <td className={td} data-c="end">
                  {m.status === "paid" ? (
                    <Badge tone="good">{t("Paid")}</Badge>
                  ) : (
                    <Badge tone={m.overdue ? "danger" : m.isMe ? "warn" : "none"}>
                      {m.overdue ? t("Late") : m.isMe ? t("You owe") : t("Not yet")}
                    </Badge>
                  )}
                </td>
                <td className={`${td} text-ink-2`} data-c="sub" data-label={t("Received")}>
                  {m.receivedAt ? moment(m.receivedAt) : t("Not yet")}
                </td>
                <td className={`${td} num text-ink-2`} data-c="sub" data-label={t("Paid on time")}>
                  {t("{a} of {b}", { a: m.paidOnTime, b: m.paidTotal })}
                </td>
                <td className={td} data-c="sub" data-label={t("Trust")}>
                  <TrustChips m={m} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </Card>
  );
}

function ScheduleTab({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const me = useMe();
  const pot = d.circle.contributionMinor * d.members.length;
  return (
    <Card>
      <CardHead title={t("Who receives when")} sub={t("It only changes by agreement, and everyone is told.")} />
      <ol>
        {d.cycles.map((y) => {
          const past = y.status === "paid_out";
          const now = y.id === d.current?.id;
          return (
            <li key={y.id} className="flex items-center gap-4 border-line border-b py-4 last:border-0">
              <span
                className={`num grid size-9 shrink-0 place-items-center rounded-full font-semibold text-[13px] ${past ? "bg-[#213f91] text-white" : now ? "bg-card text-hot ring-2 ring-hot" : "bg-sunk text-ink-2"}`}
              >
                {past ? <Icon name="check" size={16} /> : y.number}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-[15px]">
                  {y.recipientName}
                  {y.recipientId === me.id && ` (${t("you")})`}
                </span>
                <span className="block text-[13px] text-muted">
                  {past && y.paidOutAt
                    ? t("Received on {date}", { date: moment(y.paidOutAt) })
                    : now
                      ? t("Receives when the cycle closes")
                      : t("Receives {date}", { date: dayShort(y.dueOn) })}
                </span>
              </span>
              <span className="num text-right font-medium text-[15px]">
                {naira(past && y.netMinor !== null ? y.netMinor : pot)}
                {past && y.holdbackMinor > 0 && (
                  <span className="block font-normal text-[12px] text-muted">
                    {t("{held} held back", { held: naira(y.holdbackMinor) })}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function StatementTab({ id }: { id: string }) {
  const { t } = useLang();
  const statement = useQuery<StatementDto>(`/circles/${id}/statement`);
  const [error, setError] = useState("");
  const download = () => {
    setError("");
    void api.download(`/circles/${id}/statement.csv`, "ajo-statement.csv").catch((e) => setError(t(errorText(e))));
  };
  return (
    <Loaded query={statement}>
      {(s) => (
        <div className="grid gap-4">
          <section className="paper grid grid-cols-2 divide-y divide-line md:grid-cols-4 md:divide-x md:divide-y-0">
            <div className="p-4 md:px-5">
              <Stat label={t("Collected so far")} value={naira(s.balanceMinor)} icon="bank" />
            </div>
            <div className="border-line border-l p-4 md:px-5">
              <Stat label={t("Paid in, all time")} value={naira(s.paidInMinor)} icon="up" />
            </div>
            <div className="p-4 md:px-5">
              <Stat label={t("Paid out, all time")} value={naira(s.paidOutMinor)} icon="arrow" />
            </div>
            <div className="border-line border-l p-4 md:px-5">
              <div className="flex items-center justify-between gap-2">
                <p className="tiny-caps text-muted">{t("Last checked")}</p>
                <span
                  aria-hidden
                  className={`grid size-[26px] shrink-0 place-items-center rounded-[5px] border ${
                    s.books.balanced ? "border-good/25 bg-good-tint text-good" : "border-hot/25 bg-hot-tint text-hot"
                  }`}
                >
                  <Icon name={s.books.balanced ? "check" : "alert"} size={13} />
                </span>
              </div>
              <p
                className={`mt-1.5 flex items-center gap-1.5 font-semibold text-[14.5px] ${s.books.balanced ? "text-good" : "text-hot"}`}
              >
                <Icon name={s.books.balanced ? "check" : "alert"} size={16} />
                {s.books.balanced ? t("Balanced") : t("Being looked at")}
              </p>
              <p className="mt-1 text-[12.5px] text-muted">{moment(s.books.checkedAt)}</p>
            </div>
          </section>
          <Card>
            <CardHead
              title={t("Every movement")}
              sub={t("From a ledger no one can edit.")}
              right={
                <Button kind="line" size="s" onClick={download}>
                  <Icon name="down" size={15} />
                  {t("Download CSV")}
                </Button>
              }
            />
            {error && <Notice tone="hot">{error}</Notice>}
            {!s.lines.length ? (
              <Empty art="card">{t("Nothing yet. The first payment will be the first line.")}</Empty>
            ) : (
              <Scroll>
                <table className="ledger w-full text-[14px]">
                  <thead>
                    <tr className="border-line border-b">
                      <th className={th}>{t("Date")}</th>
                      <th className={th}>{t("Description")}</th>
                      <th className={th}>{t("Reference")}</th>
                      <th className={`${th} text-right`}>{t("Amount")}</th>
                      <th className={`${th} text-right`}>{t("Balance")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[...s.lines].reverse().map((l) => (
                      <tr key={l.reference}>
                        <td className={`${td} whitespace-nowrap text-ink-2`} data-c="sub">
                          {moment(l.at)}
                        </td>
                        <td className={td} data-c="lead">
                          {l.memo}
                        </td>
                        <td className={`${td} font-mono text-[12px] text-muted`} title={l.reference} data-c="sub">
                          {shortRef(l.reference)}
                        </td>
                        <td
                          className={`${td} num text-right font-medium ${l.amountMinor > 0 ? "text-good" : ""}`}
                          data-c="end"
                        >
                          {l.amountMinor > 0 ? "+" : "−"}
                          {naira(Math.abs(l.amountMinor))}
                        </td>
                        <td className={`${td} num text-right text-ink-2`} data-c="end2">
                          {naira(l.balanceMinor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            )}
          </Card>
        </div>
      )}
    </Loaded>
  );
}

function SettingsTab({ d, id, reload }: { d: CircleDetailDto; id: string; reload: () => Promise<void> }) {
  const { t } = useLang();
  const me = useMe();
  const [error, setError] = useState("");
  const c = d.circle;
  const setAutopay = (on: boolean) => {
    setError("");
    api
      .put(`/circles/${id}/autopay`, { on })
      .then(reload)
      .catch((e) => setError(t(errorText(e))));
  };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.3fr_1fr] lg:gap-6">
      <Card>
        <CardHead title={t("Circle rules")} sub={t("Fixed after the start, so nobody can change them.")} />
        <dl className="divide-y divide-line">
          {[
            [t("Contribution"), naira(c.contributionMinor)],
            [t("How often"), c.frequency === "weekly" ? t("Weekly") : t("Monthly")],
            [t("Members"), String(d.members.length)],
            [t("Owner"), c.ownerName],
            [t("Reminders"), t("3 days before, 1 day before, and on the day")],
            [t("Days of grace"), String(c.graceDays)],
            [t("Held back from early pots"), c.holdbackPct ? t("Up to {pct}%", { pct: c.holdbackPct }) : t("Nothing")],
            [t("How the money moves"), c.moneyMode === "cash" ? t("Cash, with a collector") : t("Through Ajo")],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-3 text-[14px]">
              <dt className="text-muted">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <div className="grid gap-5 lg:gap-6">
        {c.canManage && <RenameCard d={d} reload={reload} />}
        {c.status === "running" && (
          <Card className="py-4 md:py-6">
            <h2 className="text-[16px]">{t("Autopay for this circle")}</h2>
            {me.card ? (
              <>
                <p className="mt-1 text-[14px] text-ink-2">{me.card}</p>
                <Button kind="line" size="s" className="mt-3" onClick={() => setAutopay(!c.myAutopay)}>
                  {c.myAutopay ? t("Turn off autopay") : t("Turn on autopay")}
                </Button>
              </>
            ) : (
              <p className="mt-1 text-[14px] text-ink-2">
                {t('Nothing saved. Add one below, or turn on "Pay automatically each time" when you next pay by card.')}
              </p>
            )}
            {error && <Notice tone="hot">{error}</Notice>}
          </Card>
        )}
        <Card className="py-4 md:py-6">
          <h2 className="text-[16px]">{t("Leaving this circle")}</h2>
          <p className="mt-1 text-[14px] text-ink-2 leading-relaxed">
            {t(
              "Once a circle has started, nobody can leave until everyone has received their pot. Every pot depends on every payment.",
            )}
          </p>
          <p className="tiny-caps mt-4 text-muted">{t("If paying gets hard")}</p>
          <ul className="mt-2 divide-y divide-line border-line border-y text-[14px]">
            {!c.isOwner && (
              <li className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-ink-2">
                  {t("Tell {name} early. Most problems are solved by talking.", { name: firstName(c.ownerName) })}
                </span>
                <Link
                  to={`/circles/${id}/messages`}
                  className="shrink-0 font-semibold text-hot underline-offset-4 hover:underline"
                >
                  {t("Message")}
                </Link>
              </li>
            )}
            <li className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-ink-2">
                {t("Need your pot sooner? Ask to swap turns, or ask for an emergency turn.")}
              </span>
              <Link
                to={`/circles/${id}/turns`}
                className="shrink-0 font-semibold text-hot underline-offset-4 hover:underline"
              >
                {t("Turns")}
              </Link>
            </li>
            <li className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-ink-2">
                {t(
                  "If you stop paying: your days of grace come first, then money held back from your pot, then it becomes a debt you pay back.",
                )}
              </span>
              <Link to="/protection" className="shrink-0 font-semibold text-hot underline-offset-4 hover:underline">
                {t("How it works")}
              </Link>
            </li>
          </ul>
          {c.isOwner && (
            <p className="mt-3 text-[13.5px] text-ink-2">
              {t("As the owner you can't leave, but you can hand the circle to another member.")}{" "}
              <Link to={`/circles/${id}/turns`} className="font-semibold text-hot underline underline-offset-4">
                {t("Hand it over")}
              </Link>
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

/** The owner (or a co-owner) renames the circle. Only the name changes; every rule and payment stays. */
function RenameCard({ d, reload }: { d: CircleDetailDto; reload: () => Promise<void> }) {
  const { t } = useLang();
  const [name, setName] = useState(d.circle.name);
  const [saved, setSaved] = useState(false);
  const f = useSubmit();
  const changed = name.trim() && name.trim() !== d.circle.name;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!changed) return;
    void f.run(async () => {
      await api.put(`/circles/${d.circle.id}/name`, { name: name.trim() });
      forgetAnswers();
      await reload();
      setSaved(true);
    });
  };
  return (
    <Card className="py-5">
      <form onSubmit={save} noValidate>
        <Field
          label={t("Circle name")}
          value={name}
          maxLength={80}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
          error={f.fields.name}
        />
        <p className="mt-1.5 text-[12.5px] text-muted">
          {t("Only the name changes. Every rule and payment stays the same.")}
        </p>
        {f.error && <Notice tone="hot">{f.error}</Notice>}
        <div className="mt-3 flex items-center gap-3">
          <Button kind="ink" size="s" type="submit" disabled={!changed || f.busy}>
            {t("Save name")}
          </Button>
          {saved && <span className="text-[13px] font-semibold text-hot">{t("Saved")}</span>}
        </div>
      </form>
    </Card>
  );
}

/** Before the start, the owner can call it off. Nothing has been paid, and everyone who joined is told. */
function CancelCircleCard({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const nav = useNavigate();
  const [asking, setAsking] = useState(false);
  const f = useSubmit();
  const others = d.members.filter((m) => !m.isMe).length;
  const cancel = () =>
    void f.run(async () => {
      await api.post(`/circles/${d.circle.id}/cancel`);
      forgetAnswers();
      nav("/circles", {
        replace: true,
        state: { notice: t("{circle} was cancelled. Everyone who joined has been told.", { circle: d.circle.name }) },
      });
    });
  return (
    <Card className="py-5">
      <p className="font-semibold text-[14px] text-ink">{t("Cancel this circle")}</p>
      <p className="mt-0.5 text-[13px] text-ink-2 leading-snug">
        {t("Changed your mind? Nobody has paid anything yet, so nothing is lost. It leaves your list for good.")}
      </p>
      <Button kind="line" size="s" className="mt-3" onClick={() => setAsking(true)}>
        {t("Cancel circle")}
      </Button>
      {asking &&
        createPortal(
          <Dialog
            label={t("Cancel {circle}?", { circle: d.circle.name })}
            onClose={() => setAsking(false)}
            className="grid place-items-center bg-ink/60 p-4"
            panelClass="paper w-full max-w-[440px] p-5 md:p-6"
          >
            <h2 className="font-semibold text-[18px]">{t("Cancel {circle}?", { circle: d.circle.name })}</h2>
            <p className="mt-2 text-[14.5px] text-ink-2 leading-relaxed">
              {others === 0
                ? t("Nobody else has joined. The circle will leave your list for good.")
                : others === 1
                  ? t("1 person has joined. They'll get a message that it won't go ahead. Nobody has paid anything.")
                  : t(
                      "{n} people have joined. They'll each get a message that it won't go ahead. Nobody has paid anything.",
                      {
                        n: others,
                      },
                    )}
            </p>
            {f.error && (
              <div className="mt-3">
                <Notice tone="hot">{f.error}</Notice>
              </div>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2.5">
              <Button kind="line" onClick={() => setAsking(false)}>
                {t("Keep the circle")}
              </Button>
              <Button kind="ink" disabled={f.busy} onClick={cancel}>
                {f.busy ? <Spinner /> : t("Cancel circle")}
              </Button>
            </div>
          </Dialog>,
          document.body,
        )}
    </Card>
  );
}

/** What an old link to a cancelled circle shows: calm, and clear that no money was involved. */
function CancelledCircle({ d }: { d: CircleDetailDto }) {
  const { t } = useLang();
  const c = d.circle;
  const when = c.cancelled ? dayLong(lagosDay(c.cancelled.at)) : "";
  return (
    <div className="rise desk paper mx-auto max-w-[640px] p-6 md:p-8">
      <span aria-hidden className="grid size-10 place-items-center rounded-[10px] bg-sunk text-muted">
        <Icon name="x" />
      </span>
      <h1 className="mt-3 text-[26px]">{t("{circle} was cancelled", { circle: c.name })}</h1>
      <p className="mt-1.5 text-[15px] text-ink-2 leading-relaxed">
        {c.cancelled?.reason === "expired"
          ? t("It never started, so Ajo closed it on {date}. Nobody had paid anything.", { date: when })
          : t("The owner cancelled it before it started, on {date}. Nobody had paid anything.", { date: when })}
      </p>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <LinkButton to="/circles" kind="ink">
          {t("Your circles")}
        </LinkButton>
        <LinkButton to="/circles/new" kind="line">
          {t("Start a new circle")}
        </LinkButton>
      </div>
    </div>
  );
}

// ---------- Before the start ----------
function InviteCard({ c, places }: { c: CircleDetailDto["circle"]; places: number }) {
  const { t } = useLang();
  const [invite, setInvite] = useState<CreatedInviteDto | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  // the link is ready the moment you arrive: sharing it is the next thing anyone wants to do
  // biome-ignore lint/correctness/useExhaustiveDependencies: one link per circle, not one per redraw
  useEffect(() => {
    let gone = false;
    api
      .post<CreatedInviteDto>(`/circles/${c.id}/invites`)
      .then((made) => {
        if (!gone) setInvite(made);
      })
      .catch((e) => {
        if (!gone) setError(t(errorText(e)));
      });
    return () => {
      gone = true;
    };
  }, [c.id]);
  const copy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(true);
    } catch {
      setError(t("Your browser wouldn't copy it. Select the link and copy it by hand."));
    }
  };
  const message = invite
    ? t("Join my savings circle, {name}, on Ajo. See who's in and what it costs: {url}", {
        name: c.name,
        url: invite.url,
      })
    : "";
  const share = () => void navigator.share?.({ text: message }).catch(() => {});
  return (
    <Card className="py-5 md:py-7">
      <h2 className="text-[16px]">{t("Invite people")}</h2>
      <p className="mt-0.5 text-[14px] text-ink-2">
        {places
          ? t("Anyone with this link can join until the circle is full. It expires in 7 days.")
          : t("The circle is full")}
      </p>
      {error && (
        <div className="mt-2">
          <Notice tone="hot">{error}</Notice>
        </div>
      )}
      {invite && places > 0 && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[42px] flex-1 basis-[180px] items-center justify-center gap-2 rounded-[6px] bg-hot px-4 font-semibold text-[14px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(13_13_13/0.08)] transition-colors hover:bg-hot-2"
            >
              {t("Send on WhatsApp")} <Icon name="arrow" size={16} />
            </a>
            {"share" in navigator && (
              <Button kind="line" size="l" onClick={share}>
                {t("Share")}
              </Button>
            )}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input
              readOnly
              aria-label={t("Invite link")}
              value={invite.url}
              onFocus={(e) => e.target.select()}
              className="type min-h-9 min-w-0 flex-1 rounded-[6px] border border-line bg-sunk px-3 text-[13px]"
            />
            <Button kind="line" size="s" onClick={() => void copy()}>
              {copied ? t("Copied") : t("Copy")}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

function Forming({ d, reload }: { d: CircleDetailDto; reload: () => Promise<void> }) {
  const { t } = useLang();
  const nav = useNavigate();
  const c = d.circle;
  const [order, setOrder] = useState(d.members);
  const [share, setShare] = useState(false);
  const f = useSubmit();
  useEffect(() => setOrder(d.members), [d.members]);
  const places = c.maxMembers - d.members.length;
  const choosing = c.turnMode === "choose";

  const move = (i: number, by: number) => {
    const next = [...order];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x!);
    setOrder(next);
    void f.run(async () => {
      await api.put(`/circles/${c.id}/order`, { userIds: next.map((m) => m.userId) });
      await reload();
    });
  };
  const start = () =>
    void f.run(async () => {
      await api.post(`/circles/${c.id}/start`);
      await reload();
    });
  const [leaving, setLeaving] = useState(false);
  const leave = () =>
    void f.run(async () => {
      await api.post(`/circles/${c.id}/leave`);
      // the lists ask again, so the circle is gone from them at once
      forgetAnswers();
      nav("/circles", { replace: true, state: { notice: t("You left {circle}.", { circle: c.name }) } });
    });
  const setMode = (mode: "owner" | "choose") =>
    void f.run(async () => {
      await api.put(`/circles/${c.id}/turn-mode`, { mode });
      await reload();
    });
  const pick = (position: number) =>
    void f.run(async () => {
      await api.post(`/circles/${c.id}/turn`, { position });
      await reload();
    });

  return (
    <Page
      title={c.name}
      sub={`${naira(c.contributionMinor)} ${frequencyWord(c.frequency, t)} · ${t("Starts {date}", { date: dayShort(c.startsOn) })}`}
      right={
        c.isOwner ? (
          <Button kind="ink" disabled={f.busy} onClick={start}>
            {t("Start circle")}
          </Button>
        ) : undefined
      }
    >
      {f.error && (
        <div className="mb-4">
          <Notice tone="hot">{f.error}</Notice>
        </div>
      )}
      {c.againOf && (
        <div className="mb-4">
          <Notice>{t("Everyone from the last round has been told, and can join from their email.")}</Notice>
        </div>
      )}
      {c.startsOn < todayInLagos() && (
        <div className="mb-4">
          <Notice tone="hot">
            {c.isOwner
              ? t(
                  "The start date has passed. Start the circle with the people who joined, or cancel it. If nothing happens, Ajo closes it on {date}.",
                  {
                    date: dayLong(dayPlus(c.startsOn, START_CLOSE_DAYS)),
                  },
                )
              : t(
                  "The start date has passed, and {name} hasn't started the circle yet. If it doesn't start, Ajo closes it on {date}. Nothing has been paid.",
                  {
                    name: firstName(c.ownerName),
                    date: dayLong(dayPlus(c.startsOn, START_CLOSE_DAYS)),
                  },
                )}
          </Notice>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.25fr]">
        <div className="grid gap-5">
          <Card className="py-5 md:py-7">
            <div className="flex items-center gap-4">
              <SealMeter
                seed={c.id}
                total={c.maxMembers}
                done={d.members.length}
                label={t("{a} of {b} joined", { a: d.members.length, b: c.maxMembers })}
                className="size-12"
              />
              <div className="min-w-0">
                <p className="font-semibold text-[13px]">
                  {t("{a} of {b} joined", { a: d.members.length, b: c.maxMembers })}
                </p>
                <h2 className="text-[18px]">
                  {places ? t("{n} places left", { n: places }) : t("The circle is full")}
                </h2>
                <p className="mt-0.5 text-[14px] text-ink-2">
                  {t("You can start with fewer members. The pot gets smaller.")}
                </p>
              </div>
            </div>
          </Card>
          {c.canManage ? (
            <InviteCard c={c} places={places} />
          ) : (
            <Card className="py-5 md:py-7">
              <h2 className="text-[16px]">{t("Waiting for {name} to start", { name: c.ownerName })}</h2>
              <p className="mt-0.5 text-[14px] text-ink-2">{t("You can leave any time before the start.")}</p>
              <Button kind="line" size="s" className="mt-3" onClick={() => setLeaving(true)}>
                {t("Leave this circle")}
              </Button>
              {leaving &&
                createPortal(
                  <Dialog
                    label={t("Leave {circle}?", { circle: c.name })}
                    onClose={() => setLeaving(false)}
                    className="grid place-items-center bg-ink/60 p-4"
                    panelClass="paper w-full max-w-[440px] p-5 md:p-6"
                  >
                    <h2 className="font-semibold text-[18px]">{t("Leave {circle}?", { circle: c.name })}</h2>
                    <p className="mt-2 text-[14.5px] text-ink-2 leading-relaxed">
                      {t(
                        "Your place opens for someone else. Nothing has been paid, so nothing is taken from you. While the circle hasn't started, you can join again with an invite.",
                      )}
                    </p>
                    {f.error && (
                      <div className="mt-3">
                        <Notice tone="hot">{f.error}</Notice>
                      </div>
                    )}
                    <div className="mt-5 flex flex-wrap justify-end gap-2.5">
                      <Button kind="line" onClick={() => setLeaving(false)}>
                        {t("Stay")}
                      </Button>
                      <Button kind="ink" disabled={f.busy} onClick={leave}>
                        {f.busy ? <Spinner /> : t("Leave circle")}
                      </Button>
                    </div>
                  </Dialog>,
                  document.body,
                )}
            </Card>
          )}
          {c.canManage && (
            <Card className="py-5">
              <Segments
                label={t("Who decides the turns")}
                value={c.turnMode}
                onChange={setMode}
                options={[
                  ["owner", t("The owner")],
                  ["choose", t("Everyone picks their own")],
                ]}
              />
            </Card>
          )}
          {c.moneyMode === "online" && <EarlyTurnsCard d={d} reload={reload} />}
          {c.canManage && <RenameCard d={d} reload={reload} />}
          {c.isOwner && <CancelCircleCard d={d} />}
        </div>
        <div className="grid gap-5">
          {choosing ? (
            <Card>
              <CardHead
                title={t("Pick your turn")}
                sub={t("Lower turns collect sooner. Nobody can take a turn that's already held.")}
              />
              <ol className="divide-y divide-line">
                {Array.from({ length: c.maxMembers }, (_, i) => i + 1).map((turn) => {
                  const holder = d.members.find((m) => m.position === turn);
                  return (
                    <li key={turn} className="flex min-h-14 items-center gap-3 py-2">
                      <span className="num w-6 text-[14px] text-muted">{turn}</span>
                      {holder ? (
                        <>
                          <Avatar name={holder.name} />
                          <span className="min-w-0 flex-1 truncate text-[15px]">
                            {holder.name}
                            {holder.isMe && <span className="text-muted"> ({t("you")})</span>}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="min-w-0 flex-1 text-[15px] text-muted">{t("Open")}</span>
                          <Button
                            kind="line"
                            size="s"
                            disabled={f.busy}
                            onClick={() => pick(turn)}
                            aria-label={t("Take turn {n}", { n: turn })}
                          >
                            {t("Take it")}
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            </Card>
          ) : (
            <Card>
              <CardHead
                title={t("Payout order")}
                sub={
                  c.isOwner
                    ? t("Set it now. It's fixed when the circle starts.")
                    : t("The owner sets this. It's fixed when the circle starts.")
                }
              />
              <ol className="divide-y divide-line">
                {order.map((m, i) => (
                  <li key={m.userId} className="flex min-h-14 items-center gap-3 py-2">
                    <span className="num w-5 text-[13px] text-muted">{i + 1}</span>
                    <Avatar name={m.name} />
                    <span className="min-w-0 flex-1 truncate text-[15px]">
                      {m.name}
                      {m.isMe && <span className="text-muted"> ({t("you")})</span>}
                    </span>
                    {c.isOwner && (
                      <>
                        <button
                          type="button"
                          aria-label={t("Move {name} up", { name: m.name })}
                          disabled={i === 0 || f.busy}
                          onClick={() => move(i, -1)}
                          className="grid size-10 place-items-center hover:bg-sunk disabled:opacity-25"
                        >
                          <Icon name="up" size={16} />
                        </button>
                        <button
                          type="button"
                          aria-label={t("Move {name} down", { name: m.name })}
                          disabled={i === order.length - 1 || f.busy}
                          onClick={() => move(i, 1)}
                          className="grid size-10 place-items-center hover:bg-sunk disabled:opacity-25"
                        >
                          <Icon name="dn" size={16} />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ol>
              {c.canManage && (
                <div className="border-line border-t py-3">
                  <Button
                    kind="line"
                    size="s"
                    disabled={f.busy}
                    onClick={() =>
                      void f.run(async () => {
                        await api.post(`/circles/${c.id}/order/by-record`);
                        await reload();
                      })
                    }
                  >
                    {t("Order by payment record")}
                  </Button>
                  <p className="mt-1 text-[13px] text-muted">
                    {t(
                      "Good records collect first. Only people who agree are counted, and only the order shows, never a record.",
                    )}
                  </p>
                </div>
              )}
            </Card>
          )}
          {!choosing && (
            <Card className="py-4">
              <label className="flex min-h-11 items-start gap-3 text-[14px]">
                <input
                  type="checkbox"
                  checked={share}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setShare(on);
                    void f.run(() => api.put(`/circles/${c.id}/share-record`, { on }));
                  }}
                  className="mt-0.5 size-5 accent-[#213f91]"
                />
                <span>{t("Let this circle's order use my payment record")}</span>
              </label>
            </Card>
          )}
          <ShowRecordCard d={d} />
        </div>
      </div>
    </Page>
  );
}

export function Person() {
  const { t } = useLang();
  const { circleId = "", userId = "" } = useParams();
  const record = useQuery<MemberRecordDto>(`/circles/${circleId}/members/${userId}`);
  return (
    <Loaded query={record}>
      {(r) => (
        <div className="rise desk">
          <Cover top>
            <div className="py-6 md:py-10">
              <Link to={`/circles/${circleId}`} className="font-semibold text-[14px] underline underline-offset-4">
                {r.circle}
              </Link>
              <div className="mt-5 flex flex-wrap items-center gap-5">
                <Avatar name={r.name} size={84} />
                <div className="min-w-0">
                  <h1 className="display text-[28px] md:text-[32px]">{r.name}</h1>
                  <p className="mt-2 text-[15px] text-ink-2">{t("In your {name}.", { name: r.circle })}</p>
                </div>
              </div>
            </div>
          </Cover>
          <div className="mx-auto mt-5 grid max-w-[1240px] items-start gap-5 md:mt-8 lg:grid-cols-[1.6fr_1fr] lg:gap-6">
            <Paper className="p-4 md:p-8">
              <p className="tiny-caps text-muted">{t("Paid on time")}</p>
              <p className="display mt-2 text-[28px] md:text-[32px]">{t("{a} of {b}", { a: r.onTime, b: r.total })}</p>
              <div
                className="mt-5 flex flex-wrap gap-1.5"
                role="img"
                aria-label={t("{a} of {b} payments on time", { a: r.onTime, b: r.total })}
              >
                {r.record.map((ok, i) => (
                  <span
                    key={i}
                    className={`block size-5 border md:size-7 ${ok ? "border-ink bg-ink" : "border-hot bg-hot"}`}
                  />
                ))}
              </div>
              <p className="mt-3 text-[14px] text-muted">
                {r.total ? t("One box per payment, oldest first. Red was late or unpaid.") : t("No payments due yet.")}
              </p>
            </Paper>
            <Paper>
              <dl>
                {[
                  [t("Circles finished"), String(r.circlesFinished)],
                  [t("Pots received"), String(r.potsReceived)],
                  [t("With Ajo since"), monthYear(r.since)],
                ].map(([k, v]) => (
                  <div key={k} className="border-line border-b px-4 py-4 md:px-6">
                    <dt className="tiny-caps text-muted">{k}</dt>
                    <dd className="display mt-1.5 text-[24px]">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="px-4 py-4 text-[14px] text-muted leading-relaxed md:px-6">
                {t(
                  "Only people who share a circle with {name} can see this, and it only shows payment dates. Never bank details.",
                  { name: firstName(r.name) },
                )}
              </p>
            </Paper>
          </div>
        </div>
      )}
    </Loaded>
  );
}

// ---------- An invitation ----------
/** The date of the last payment: the first one, then one period per member after it. */
const lastPaymentDay = (first: string, periods: number, weekly: boolean) => {
  const d = new Date(`${first}T12:00:00Z`);
  if (weekly) d.setUTCDate(d.getUTCDate() + 7 * (periods - 1));
  else d.setUTCMonth(d.getUTCMonth() + (periods - 1));
  return d.toISOString().slice(0, 10);
};

export function Invite() {
  const { t } = useLang();
  const { token = "" } = useParams();
  const nav = useNavigate();
  const { me, checking } = useSession();
  const invite = useQuery<InviteDto>(`/invites/${token}`);
  const f = useSubmit();
  const [params] = useSearchParams();
  const here = safeNext(`/invites/${token}?join=1`);
  // back from signing up to join: straight to what they're promising, never a silent join
  const [step, setStep] = useState(params.get("join") === "1" ? 1 : 0);
  const [canPay, setCanPay] = useState<boolean | null>(null);
  const [spare, setSpare] = useState<boolean | null>(null);
  const [knows, setKnows] = useState<boolean | null>(null);
  const [understood, setUnderstood] = useState(false);
  const join = () =>
    void f.run(async () => {
      const r = await api.post<{ circleId: string }>(`/invites/${token}/accept`, {
        agreed: true,
        version: COMMITMENT_VERSION,
      });
      nav(`/circles/${r.circleId}`, { replace: true });
    });
  const i = invite.data;
  const open = i && !i.alreadyMember && i.status === "forming" && i.members < i.maxMembers;
  const flow = !!(open && me && step > 0);
  const weekly = i?.frequency === "weekly";
  const per = weekly ? t("week") : t("month");
  const plural = i ? (weekly ? t("{n} weeks", { n: i.maxMembers }) : t("{n} months", { n: i.maxMembers })) : "";
  const pot = i ? i.contributionMinor * i.maxMembers : 0;
  const last = i ? lastPaymentDay(i.startsOn, i.maxMembers, weekly) : "";
  const notReady = canPay === false || spare === false;
  const ready = canPay === true && spare === true && knows !== null && understood;
  const yesNo = (value: boolean | null, set: (v: boolean) => void, label: string) => (
    <div
      role="group"
      aria-label={label}
      className="segmented yn mt-2.5 md:!grid"
      style={{ gridTemplateColumns: "1fr 1fr" }}
    >
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => set(v)}
          className={`segmented-item md:!min-h-[38px] md:!rounded-[11px] md:!border-0 ${value === v ? "on" : ""}`}
        >
          {v ? t("Yes") : t("No")}
        </button>
      ))}
    </div>
  );
  return (
    <div className="flex min-h-svh flex-col bg-sunk text-ink">
      <header className="shell-bar shrink-0">
        <div className="mx-auto flex h-[60px] max-w-[1160px] items-center justify-between gap-4 px-4 md:px-8">
          <Link to="/" aria-label="Ajo home">
            <Brand />
          </Link>
          <div className="flex items-center gap-2">
            <LangSelect />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="grid flex-1 place-items-center px-4 py-8">
        <div className="rise w-full max-w-[480px]">
          <div className="paper p-6 md:p-8">
            {invite.loading && !invite.data && !invite.error && <Loading />}
            {invite.error &&
              (invite.error.status === 404 ? (
                <div role="alert">
                  <span className="grid size-11 place-items-center rounded-full bg-sunk text-ink-2">
                    <Icon name="lock" />
                  </span>
                  <h1 className="mt-4 text-[24px]">{t("This invite has expired")}</h1>
                  <p className="mt-1 text-[15px] text-ink-2">{t("Ask the person who sent it for a new link.")}</p>
                </div>
              ) : (
                <Failed error={invite.error} retry={() => void invite.reload()} />
              ))}

            {i && flow && (
              <div className="mb-6">
                <div className="flex items-center justify-between text-[12.5px] text-muted">
                  <span className="font-semibold">{i.name}</span>
                  <span>{t("Step {a} of {b}", { a: step, b: 3 })}</span>
                </div>
                <ProgressBar className="mt-2" total={3} done={step} label={t("Step {a} of {b}", { a: step, b: 3 })} />
              </div>
            )}

            {i && !flow && <InviteBody i={i} />}

            {i && flow && step === 1 && (
              <section aria-labelledby="promise">
                <h1 id="promise" className="display text-[24px] md:text-[28px]">
                  {t("What you're promising")}
                </h1>
                <div className="mt-5 rounded-[16px] border border-line bg-head p-5">
                  <p className="text-[13px] text-muted">
                    {t("{amount} every {per}, for {plural}", { amount: naira(i.contributionMinor), per, plural })}
                  </p>
                  <p className="amount mt-1.5 text-[32px] text-ink">{t("{amount} in all", { amount: naira(pot) })}</p>
                  <dl className="mt-4 grid grid-cols-2 gap-3 border-line border-t pt-4 text-[13.5px]">
                    <div>
                      <dt className="text-muted">{t("First payment")}</dt>
                      <dd className="mt-0.5 font-semibold">{dayLong(i.startsOn)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t("Last payment")}</dt>
                      <dd className="mt-0.5 font-semibold">{dayLong(last)}</dd>
                    </div>
                  </dl>
                </div>
                <p className="mt-4 text-[14.5px] text-ink-2 leading-relaxed">
                  {t(
                    "By joining, you agree to pay {amount} every {per} for {plural}, if the circle fills. Your turn to receive is set when the circle starts.",
                    { amount: naira(i.contributionMinor), per, plural },
                  )}
                </p>
                <div className="mt-4 flex gap-3 rounded-[14px] bg-warn-tint p-4 text-[14px] text-warn leading-relaxed">
                  <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
                  <p>
                    {t(
                      "If your turn is early, you'll receive {pot} before you've paid most of it. The circle is trusting you to keep paying.",
                      { pot: naira(pot) },
                    )}
                  </p>
                </div>
              </section>
            )}

            {i && flow && step === 2 && (
              <section aria-labelledby="stop">
                <h1 id="stop" className="display text-[24px] md:text-[28px]">
                  {t("If you stop paying")}
                </h1>
                <p className="mt-1.5 text-[14.5px] text-ink-2">
                  {t("This is what happens, so nobody else loses money.")}
                </p>
                <a
                  href="/protection"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 font-semibold text-[14px] text-hot hover:underline"
                >
                  {t("Read how Ajo protects your money")} <Icon name="arrow" size={14} />
                </a>
                <ol className="mt-5 grid gap-3">
                  {[
                    i.graceDays
                      ? t("You have {n} days of grace after each due date.", { n: i.graceDays })
                      : t("There are no days of grace: a payment is late the day after it's due."),
                    ...(i.holdbackPct
                      ? [
                          t(
                            "Up to {pct}% of your pot ({amount}) waits until you've finished paying, never more than you still owe. The last person has none held back.",
                            {
                              pct: i.holdbackPct,
                              amount: naira(Math.round((pot * i.holdbackPct) / 100)),
                            },
                          ),
                        ]
                      : []),
                    t("What you owe is taken from your own pot first."),
                    t("You can't join or start another circle until it's paid."),
                    t("Everyone in the circle can see it, and it stays on your payment record."),
                  ].map((line, n) => (
                    <li key={line} className="flex gap-3.5 rounded-[14px] border border-line p-4">
                      <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-[#334155] font-semibold text-[12.5px] text-white">
                        {n + 1}
                      </span>
                      <span className="pt-0.5 text-[14.5px] text-ink leading-relaxed">{line}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {i && flow && step === 3 && (
              <section aria-labelledby="ready">
                <h1 id="ready" className="display text-[24px] md:text-[28px]">
                  {t("Are you ready?")}
                </h1>
                <div className="mt-5 grid gap-5">
                  <div>
                    <p className="font-semibold text-[15px] leading-snug">
                      {t("Can you pay {amount} every {per} until {date}?", {
                        amount: naira(i.contributionMinor),
                        per,
                        date: dayLong(last),
                      })}
                    </p>
                    {yesNo(
                      canPay,
                      setCanPay,
                      t("Can you pay {amount} every {per} until {date}?", {
                        amount: naira(i.contributionMinor),
                        per,
                        date: dayLong(last),
                      }),
                    )}
                  </div>
                  <div>
                    <p className="font-semibold text-[15px] leading-snug">
                      {t("Is this money you won't need for rent, food or school fees?")}
                    </p>
                    {yesNo(spare, setSpare, t("Is this money you won't need for rent, food or school fees?"))}
                  </div>
                  <div>
                    <p className="font-semibold text-[15px] leading-snug">
                      {t("Do you know and trust {name}, who runs this circle?", { name: i.ownerName })}
                    </p>
                    {yesNo(
                      knows,
                      setKnows,
                      t("Do you know and trust {name}, who runs this circle?", { name: i.ownerName }),
                    )}
                    {knows === false && (
                      <p className="mt-2.5 text-[13.5px] text-warn leading-relaxed">
                        {t(
                          "Only join circles run by people you know. Ajo protects the money, but the people still matter.",
                        )}
                      </p>
                    )}
                  </div>
                </div>
                {notReady ? (
                  <div role="status" className="mt-6 rounded-[16px] border border-line bg-head p-5">
                    <p className="font-semibold text-[16px]">{t("Then it's wiser to wait.")}</p>
                    <p className="mt-1.5 text-[14px] text-ink-2 leading-relaxed">
                      {t(
                        "Ajo works when every payment is money you can spare. Join when you're ready, or ask {name} about a smaller circle.",
                        { name: i.ownerName },
                      )}
                    </p>
                    <LinkButton to="/" kind="line" className="mt-4">
                      {t("Not now")}
                    </LinkButton>
                  </div>
                ) : (
                  <label className="mt-6 flex cursor-pointer gap-3 rounded-[14px] border border-line p-4 text-[14px] leading-relaxed">
                    <input
                      type="checkbox"
                      checked={understood}
                      onChange={(e) => setUnderstood(e.target.checked)}
                      className="mt-0.5 size-[18px] shrink-0 accent-[#213f91]"
                    />
                    {t("I understand what I'm promising, and what happens if I stop paying.")}
                  </label>
                )}
              </section>
            )}

            {i && (
              <>
                {f.error && (
                  <div className="mt-4">
                    <Notice tone="hot">{f.error}</Notice>
                  </div>
                )}
                {i.alreadyMember ? (
                  <LinkButton to={`/circles/${i.id}`} kind="ink" size="l" className="mt-6 w-full">
                    {t("You're already in. Open the circle")}
                  </LinkButton>
                ) : i.status === "cancelled" ? (
                  <p className="mt-6 text-[15px] text-hot">
                    {t("This circle was cancelled before it started. Nothing was paid.")}
                  </p>
                ) : i.status !== "forming" ? (
                  <p className="mt-6 text-[15px] text-hot">{t("This circle has already started.")}</p>
                ) : i.members >= i.maxMembers ? (
                  <p className="mt-6 text-[15px] text-hot">{t("This circle is full.")}</p>
                ) : me ? (
                  <div className="mt-6 flex gap-2.5">
                    {step > 0 && (
                      <Button kind="line" size="l" onClick={() => setStep(step - 1)}>
                        {t("Back")}
                      </Button>
                    )}
                    {step < 3 ? (
                      <Button kind="hot" size="l" className="flex-1" onClick={() => setStep(step + 1)}>
                        {step === 0 ? t("Join this circle") : t("Continue")}
                      </Button>
                    ) : (
                      <Button
                        kind="hot"
                        size="l"
                        className="join-promise min-w-0 flex-1"
                        disabled={!ready || f.busy}
                        onClick={join}
                      >
                        {t("I promise. Join the circle")}
                      </Button>
                    )}
                  </div>
                ) : !checking ? (
                  <div className="mt-6 grid gap-2">
                    <LinkButton to={`/signup?next=${encodeURIComponent(here)}`} kind="hot" size="l" className="w-full">
                      {t("Create an account to join")}
                    </LinkButton>
                    <LinkButton to={`/signin?next=${encodeURIComponent(here)}`} kind="line" size="l" className="w-full">
                      {t("I already have an account")}
                    </LinkButton>
                  </div>
                ) : null}
                {flow && step === 3 && !notReady && !ready && (
                  <p className="mt-3 text-center text-[13px] text-muted">
                    {t("Answer all three questions and tick the box to join.")}
                  </p>
                )}
                {step === 0 && (
                  <p className="mt-3 text-center text-[13px] text-muted">{t("This invite expires in 7 days.")}</p>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function InviteBody({ i }: { i: InviteDto }) {
  const { t } = useLang();
  const per = i.frequency === "weekly" ? t("week") : t("month");
  const plural = i.frequency === "weekly" ? t("{n} weeks", { n: i.maxMembers }) : t("{n} months", { n: i.maxMembers });
  const mark = monogram(i.id, i.name);
  return (
    <>
      <div className="flex items-center gap-3.5">
        <span aria-hidden className="monogram" style={{ background: mark.colour }}>
          {mark.letters}
        </span>
        <div className="min-w-0">
          <p className="text-[13.5px] text-muted">{t("{name} wants you in", { name: i.ownerName })}</p>
          <h1 className="display truncate text-[24px] md:text-[28px]">{i.name}</h1>
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <div className="rounded-[16px] border border-line bg-head p-4">
          <p className="text-[12.5px] text-muted">{t("You pay")}</p>
          <p className="amount mt-1.5 text-[22px] text-ink">{naira(i.contributionMinor)}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">/ {per}</p>
        </div>
        <div className="rounded-[16px] border border-line bg-head p-4">
          <p className="text-[12.5px] text-muted">{t("You receive")}</p>
          <p className="amount mt-1.5 text-[22px] text-hot">{naira(i.contributionMinor * i.maxMembers)}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {t("{amount}, once", { amount: "" }).replace(/^[\s,]+/, "")}
          </p>
        </div>
      </div>
      <dl className="mt-4 divide-y divide-line rounded-[16px] border border-line text-[13.5px]">
        {[
          [t("First payment"), dayLong(i.startsOn)],
          [t("Days of grace"), String(i.graceDays)],
          [t("Held back from early pots"), i.holdbackPct ? t("Up to {pct}%", { pct: i.holdbackPct }) : t("Nothing")],
          [t("How the money moves"), i.moneyMode === "cash" ? t("Cash, with a collector") : t("Through Ajo")],
          [t("Your turn"), i.turnMode === "choose" ? t("You pick it") : t("The owner sets it")],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 px-4 py-3">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <ProgressBar
          total={i.maxMembers}
          done={i.members}
          label={t("{a} of {b} joined", { a: i.members, b: i.maxMembers })}
        />
        <p className="mt-2 text-[13px] text-ink-2">{t("{a} of {b} joined", { a: i.members, b: i.maxMembers })}</p>
      </div>
      <p className="mt-5 text-[14.5px] text-ink-2 leading-relaxed">
        {t("Saving alone, {pot} takes {rounds}. Here, you get it all on your turn, with no loan.", {
          pot: naira(i.contributionMinor * i.maxMembers),
          rounds: plural,
        })}
      </p>
    </>
  );
}
