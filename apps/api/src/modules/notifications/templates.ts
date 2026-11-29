import { naira } from "../../kernel/money.js";
import type { PushMessage } from "../../kernel/ports.js";

/** Every email is built here: one voice, one look, plain text alongside for every client. */
export type Mail = { subject: string; text: string; html: string; push?: PushMessage };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const TEST_MODE = "Test mode: no real money moved.";
/** 2026-11-09 as "9 November 2026". */
const longDay = (iso: string) =>
  new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function page(o: {
  subject: string;
  heading: string;
  body: string;
  rows?: [string, string][];
  cta?: { label: string; url: string };
  stamp?: string;
  foot?: string;
}): Mail {
  const foot = o.foot ?? TEST_MODE;
  const rows = (o.rows ?? [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:7px 0;border-bottom:1px dashed #dcdcd7;color:#5f5f64">${esc(k)}</td><td align="right" style="padding:7px 0;border-bottom:1px dashed #dcdcd7">${esc(v)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f1;padding:24px 12px"><table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border-top:4px solid #0d0d0d"><tr><td style="padding:24px;font-family:Helvetica,Arial,sans-serif;color:#0d0d0d">
<div style="background:#0d0d0d;color:#ffffff;padding:14px 18px;font-size:24px;font-weight:800;letter-spacing:-1px">ajo<span style="color:#ff6a3d">.</span></div>
<h1 style="margin:22px 0 10px;font-size:30px;line-height:1.05;letter-spacing:-1px;font-weight:800">${esc(o.heading)}</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#36363a">${esc(o.body)}</p>
${o.stamp ? `<div style="display:inline-block;margin:2px 0 14px;padding:6px 10px;border:2px solid #213f91;color:#213f91;font:bold 18px 'Courier New',monospace;letter-spacing:2px">${esc(o.stamp)}</div>` : ""}
${rows ? `<table role="presentation" width="100%" style="border-collapse:collapse;font:14px 'Courier New',monospace;margin:0 0 16px">${rows}</table>` : ""}
${o.cta ? `<a href="${esc(o.cta.url)}" style="display:inline-block;background:#213f91;color:#ffffff;padding:13px 20px;font-weight:700;text-decoration:none">${esc(o.cta.label)}</a>` : ""}
<p style="margin:22px 0 0;font-size:12.5px;color:#5f5f64">${esc(foot)}</p></td></tr></table></body></html>`;
  const text = [
    o.heading,
    "",
    o.body,
    ...(o.rows ?? []).map(([k, v]) => `${k}: ${v}`),
    ...(o.cta ? ["", `${o.cta.label}: ${o.cta.url}`] : []),
    "",
    foot,
  ].join("\n");
  // the same news for a phone: the headline, the first thing it says, and where a tap goes
  return { subject: o.subject, text, html, push: { title: o.heading, body: o.body.slice(0, 180), url: o.cta?.url } };
}

export const mail = {
  code: (code: string) =>
    page({
      subject: `Your Ajo code is ${code}`,
      heading: code,
      body: "This is your Ajo code. It expires in 10 minutes. If you did not ask for it, ignore this email.",
      foot: "Never share this code. Ajo will never ask you for it.",
    }),
  confirmCode: (code: string) =>
    page({
      subject: `Your Ajo confirmation code is ${code}`,
      heading: code,
      body: "Enter this to confirm a change to your account. It expires in 10 minutes. If you did not ask for it, ignore this email and tell us.",
      foot: "Never share this code. Ajo will never ask you for it.",
    }),
  accountExists: (signinUrl: string) =>
    page({
      subject: "You already have an Ajo account",
      heading: "You already have an account.",
      body: "Someone tried to sign up with this email. If it was you, sign in instead. If not, you can ignore this.",
      cta: { label: "Sign in", url: signinUrl },
      foot: "Nothing has changed on your account.",
    }),
  reset: (url: string) =>
    page({
      subject: "Reset your Ajo password",
      heading: "Reset your password.",
      body: "This link works once and expires in 30 minutes. If you did not ask for it, ignore this email and your password stays the same.",
      cta: { label: "Choose a new password", url },
      foot: "Ajo will never ask for your password by email.",
    }),
  passwordChanged: () =>
    page({
      subject: "Your Ajo password was changed",
      heading: "Your password was changed.",
      body: "If this was you, nothing more is needed. If it was not, reset your password straight away.",
      foot: "Your other devices have been signed out.",
    }),
  twoStep: (on: boolean) =>
    page({
      subject: `Two-step sign-in is ${on ? "on" : "off"}`,
      heading: `Two-step sign-in is ${on ? "on" : "off"}.`,
      body: on
        ? "You will be asked for an authenticator code when you sign in."
        : "If you did not turn this off, reset your password straight away.",
      foot: "This is an automatic security notice.",
    }),
  receipt: (o: { amount: number; circle: string; cycle: number; reference: string; url: string }) =>
    page({
      subject: `Receipt: ${naira(o.amount)} to ${o.circle}`,
      heading: naira(o.amount),
      body: `We received your ${naira(o.amount)} for cycle ${o.cycle} of ${o.circle}.`,
      stamp: "PAID",
      rows: [
        ["Circle", o.circle],
        ["Cycle", String(o.cycle)],
        ["Reference", o.reference],
      ],
      cta: { label: "See the statement", url: o.url },
    }),
  reminder: (o: { amount: number; circle: string; cycle: number; due: string; days: number; url: string }) =>
    page({
      subject: `${naira(o.amount)} for ${o.circle} is due ${o.days ? `in ${o.days} day${o.days > 1 ? "s" : ""}` : "today"}`,
      heading: `${naira(o.amount)} by ${longDay(o.due)}.`,
      body: `Your contribution to ${o.circle}, cycle ${o.cycle}, is due ${o.days ? `in ${o.days} day${o.days > 1 ? "s" : ""}` : "today"}.`,
      cta: { label: `Pay ${naira(o.amount)}`, url: o.url },
    }),
  payout: (o: { amount: number; circle: string; cycle: number; first: string; url: string }) =>
    page({
      subject: `${naira(o.amount)} is on its way to you`,
      heading: `It's your turn, ${o.first}.`,
      body: `${naira(o.amount)} from ${o.circle} has been sent for cycle ${o.cycle}.`,
      stamp: "SENT",
      cta: { label: "See the statement", url: o.url },
    }),
  payoutHeld: (o: { amount: number; circle: string; url: string }) =>
    page({
      subject: `Add your bank account to receive ${naira(o.amount)}`,
      heading: "Your pot is ready.",
      body: `Your ${naira(o.amount)} from ${o.circle} is ready. Add your bank account in Ajo so it can be sent.`,
      cta: { label: "Add my account", url: o.url },
    }),
  payoutHeldIdentity: (o: { circle: string; url: string }) =>
    page({
      subject: `Check your identity to receive your pot from ${o.circle}`,
      heading: "Your pot is ready.",
      body: `Before Ajo sends your pot from ${o.circle}, we need to check it's really you. It takes a minute, and your BVN isn't stored.`,
      cta: { label: "Check my identity", url: o.url },
    }),
  payoutFailed: (o: { circle: string; cycle: number; url: string }) =>
    page({
      subject: `A payout in ${o.circle} failed and will be retried`,
      heading: "A payout failed. Nothing is lost.",
      body: `The payout for cycle ${o.cycle} of ${o.circle} failed. The money is back in the pool and Ajo will retry with the same reference, so it can't be paid twice.`,
      cta: { label: "Open the circle", url: o.url },
    }),
  autopayFailed: (o: { amount: number; circle: string; url: string }) =>
    page({
      subject: `Autopay could not pay ${naira(o.amount)} to ${o.circle}`,
      heading: "Autopay didn't go through.",
      body: `We could not charge your saved card for ${o.circle}. You were not charged. Please pay by hand so your circle isn't kept waiting.`,
      cta: { label: `Pay ${naira(o.amount)}`, url: o.url },
    }),
  missed: (o: {
    circle: string;
    cycle: number;
    covered: number;
    owed: number;
    moved: boolean;
    own: boolean;
    url: string;
  }) =>
    page({
      subject: `You missed cycle ${o.cycle} of ${o.circle}`,
      heading: "This payment was missed.",
      body: o.own
        ? `The grace days for cycle ${o.cycle} of ${o.circle} ended. It was your own pot, so your share simply isn't in it.`
        : [
            `The grace days for cycle ${o.cycle} of ${o.circle} ended.`,
            o.covered > 0 ? `${naira(o.covered)} was taken from what was held back from your pot.` : "",
            o.owed > 0 ? `You still owe ${naira(o.owed)}. Until you pay, you can't join or start another circle.` : "",
            o.moved ? "Your turn has moved to the end of the order." : "",
          ]
            .filter(Boolean)
            .join(" "),
      ...(o.owed > 0 ? { cta: { label: `Pay ${naira(o.owed)}`, url: o.url } } : {}),
    }),
  potShort: (o: { circle: string; cycle: number; owed: number; url: string }) =>
    page({
      subject: `Your pot from ${o.circle} is ${naira(o.owed)} short, for now`,
      heading: "Someone didn't pay in time.",
      body: `A member missed cycle ${o.cycle} of ${o.circle}, so your pot is ${naira(o.owed)} smaller today. It is recorded as money they owe you. You get it when they pay, or from their own pot when their turn comes.`,
      cta: { label: "See the record", url: o.url },
    }),
  moneyOut: (o: { amount: number; circle: string; makeup: boolean; url: string }) =>
    page({
      subject: `${naira(o.amount)} sent to you from ${o.circle}`,
      heading: o.makeup ? "The money you were short." : "Your held-back money is home.",
      body: o.makeup
        ? `${naira(o.amount)} that a member owed you in ${o.circle} has been sent to your bank account.`
        : `${naira(o.amount)} held back from your pot in ${o.circle} has been sent to your bank account. You have paid enough that it no longer needs to wait.`,
      cta: { label: "Open the circle", url: o.url },
    }),
  turnChange: (o: { what: string; circle: string; url: string }) =>
    page({
      subject: `The order changed in ${o.circle}`,
      heading: "The order has changed.",
      body: o.what,
      cta: { label: "See the order", url: o.url },
      foot: "Every change to the order is recorded, and every member is told.",
    }),
  swapAsked: (o: { circle: string; reason: string; url: string }) =>
    page({
      subject: `Someone in ${o.circle} asked to swap turns with you`,
      heading: "Will you swap turns?",
      body: `A member of ${o.circle} would like to swap turns with you.${o.reason ? ` They said: ${o.reason}` : ""} Nothing changes unless you agree. You have 3 days.`,
      cta: { label: "Answer", url: o.url },
    }),
  voteOpened: (o: { circle: string; kind: string; reason: string; url: string }) =>
    page({
      subject: `${o.circle} needs your vote`,
      heading: o.kind === "emergency_turn" ? "A member asks to go next." : "A vote on who runs this circle.",
      body: `They said: ${o.reason}. You have 3 days to vote.`,
      cta: { label: "Vote", url: o.url },
    }),
  handoverOffered: (o: { circle: string; url: string }) =>
    page({
      subject: `You've been offered ${o.circle}`,
      heading: "Would you run this circle?",
      body: `The owner of ${o.circle} wants to hand it over to you. It only changes if you accept.`,
      cta: { label: "Answer", url: o.url },
    }),
  cashToConfirm: (o: { circle: string; url: string }) =>
    page({
      subject: `Did this cash change hands? ${o.circle}`,
      heading: "Please confirm this cash.",
      body: `Someone recorded cash in ${o.circle}. It only goes in the book when you say it happened.`,
      cta: { label: "Answer", url: o.url },
      foot: "Ajo never holds this cash. It only keeps the record.",
    }),
  disputeAnswered: (o: { found: boolean; what: string; url: string }) =>
    page({
      subject: o.found ? "We found your payment" : "We couldn't find your payment",
      heading: o.found ? "We found it." : "We couldn't find it.",
      body: o.what,
      cta: { label: "See every step", url: o.url },
    }),
  message: (o: { who: string; circle: string; body: string; url: string }) =>
    page({
      subject: `${o.who} wrote to you about ${o.circle}`,
      heading: `A message from ${o.who}.`,
      body: o.body,
      cta: { label: "Reply", url: o.url },
      foot: "You can turn these emails off in Settings.",
    }),
  emailCodeOld: (code: string, next: string) =>
    page({
      subject: `Your Ajo code is ${code}`,
      heading: code,
      body: `Someone with your password wants to change your Ajo email to ${next}. If it was you, this is the code for your current address. If not, change your password now.`,
      foot: "Ajo will never ask you for this code.",
    }),
  emailCodeNew: (code: string) =>
    page({
      subject: `Your Ajo code is ${code}`,
      heading: code,
      body: "This code proves this address is yours, for changing your Ajo email. If you didn't ask for it, ignore this.",
      foot: "Ajo will never ask you for this code.",
    }),
  emailChanged: () =>
    page({
      subject: "Your Ajo email was changed",
      heading: "Your email has changed.",
      body: "This address is no longer on your Ajo account. Your other devices were signed out. If this wasn't you, contact us straight away.",
      foot: "This message is about your account's security.",
    }),
  sealed: (o: { circle: string; cycle: number; line: number; hash: string; url: string }) =>
    page({
      subject: `Cycle ${o.cycle} of ${o.circle} is closed: your copy of the seal`,
      heading: "Keep this seal.",
      body: `Cycle ${o.cycle} of ${o.circle} has closed. This is the seal on line ${o.line} of the book. Your phone can check it any time, and because this copy is yours, nobody at Ajo can quietly change it. You don't need to do anything.`,
      rows: [
        ["Line", String(o.line)],
        ["Seal", o.hash],
      ],
      cta: { label: "Check the book", url: o.url },
      foot: "You can turn these emails off in Settings, under Receipts.",
    }),
  alert: (o: { say: string; gauge: string; value: number }) =>
    page({
      subject: `Ajo alert: ${o.say}`,
      heading: "Something needs a look.",
      body: `${o.say}. The runbook says what to do first.`,
      rows: [[o.gauge, String(o.value)]],
      foot: "Sent to admins, at most once an hour while it lasts.",
    }),
  nudge: (o: { who: string; circle: string; amount: number; due: string; url: string }) =>
    page({
      subject: `${o.who} is waiting on your ${o.circle} payment`,
      heading: "A friendly reminder.",
      body: `${o.who} asked us to remind you: your ${naira(o.amount)} for ${o.circle} is due on ${longDay(o.due)}.`,
      cta: { label: "Pay now", url: o.url },
    }),
  again: (o: { who: string; circle: string; amount: number; url: string }) =>
    page({
      subject: `${o.who} is running ${o.circle} again`,
      heading: "Same people, one more round?",
      body: `${o.who} has started ${o.circle} again, at ${naira(o.amount)}. You're not in until you say so.`,
      cta: { label: "See the new round", url: o.url },
    }),
  potAccount: (o: { amount: number; circle: string; due: string; url: string }) =>
    page({
      subject: `Your ${o.circle} pot is coming. Where should it land?`,
      heading: "Your pot is coming.",
      body: `${naira(o.amount)} from ${o.circle} is yours on ${longDay(o.due)}. Add your bank account, so it reaches you on time.`,
      cta: { label: "Add my bank account", url: o.url },
    }),
  joined: (o: { who: string; circle: string; url: string }) =>
    page({
      subject: `${o.who} joined ${o.circle}`,
      heading: `${o.who} is in.`,
      body: `${o.who} joined ${o.circle}.`,
      cta: { label: "Open the circle", url: o.url },
      foot: "You can turn these emails off in Settings.",
    }),
  youreIn: (o: { circle: string; url: string }) =>
    page({
      subject: `You're in ${o.circle}`,
      heading: "You're in.",
      body: `You joined ${o.circle}. We'll email you when it starts, and again before every payment is due.`,
      cta: { label: "Open the circle", url: o.url },
      foot: "Nothing is due until the circle starts.",
    }),
  cancelled: (o: { circle: string; reason: "owner" | "expired"; owner: boolean; url: string }) =>
    page({
      subject: `${o.circle} was cancelled`,
      heading: `${o.circle} won't go ahead.`,
      body:
        o.reason === "owner"
          ? `The owner cancelled ${o.circle} before it started. Nobody had paid anything, so nothing was taken from you.`
          : `${o.circle} never started, so Ajo closed it 30 days after its start date. Nobody had paid anything, so nothing was taken from you.`,
      cta: { label: o.owner ? "Start a new circle" : "Your circles", url: o.url },
      foot: "Nothing more will happen in this circle.",
    }),
  startNudge: (o: { circle: string; closesOn: string; url: string }) =>
    page({
      subject: `${o.circle} hasn't started yet`,
      heading: "Start it, or cancel it.",
      body: `The start date for ${o.circle} has passed. Start it now with the people who joined, or cancel it. If nothing happens, Ajo will close it on ${longDay(o.closesOn)}.`,
      cta: { label: "Open the circle", url: o.url },
      foot: "Nobody has paid anything yet.",
    }),
  left: (o: { who: string; circle: string; url: string }) =>
    page({
      subject: `${o.who} left ${o.circle}`,
      heading: `${o.who} left.`,
      body: `${o.who} left ${o.circle} before it started. Their place is open again.`,
      cta: { label: "Open the circle", url: o.url },
      foot: "You can turn these emails off in Settings.",
    }),
  started: (o: {
    circle: string;
    amount: number;
    due: string;
    turn: number;
    total: number;
    turnDue: string;
    url: string;
  }) =>
    page({
      subject: `${o.circle} has started`,
      heading: "It has started.",
      body: `${o.circle} is running. Your first ${naira(o.amount)} is due on ${longDay(o.due)}.`,
      rows: [
        ["Your first payment", `${naira(o.amount)}, ${longDay(o.due)}`],
        ["Your turn to receive", `${o.turn} of ${o.total}, ${longDay(o.turnDue)}`],
      ],
      cta: { label: "Open the circle", url: o.url },
      foot: "We'll remind you 3 days and 1 day before each payment.",
    }),
};
