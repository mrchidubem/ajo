import { naira } from "../../kernel/money.js";

/** Every email is built here: one voice, one look, plain text alongside for every client. */
export type Mail = { subject: string; text: string; html: string };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const TEST_MODE = "Test mode: no real money moved.";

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
<div style="font-size:24px;font-weight:800;letter-spacing:-1px">ajo<span style="color:#c9320f">.</span></div>
<h1 style="margin:22px 0 10px;font-size:30px;line-height:1.05;letter-spacing:-1px;font-weight:800">${esc(o.heading)}</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#36363a">${esc(o.body)}</p>
${o.stamp ? `<div style="display:inline-block;margin:2px 0 14px;padding:6px 10px;border:2px solid #c9320f;color:#c9320f;font:bold 18px 'Courier New',monospace;letter-spacing:2px">${esc(o.stamp)}</div>` : ""}
${rows ? `<table role="presentation" width="100%" style="border-collapse:collapse;font:14px 'Courier New',monospace;margin:0 0 16px">${rows}</table>` : ""}
${o.cta ? `<a href="${esc(o.cta.url)}" style="display:inline-block;background:#c9320f;color:#ffffff;padding:13px 20px;font-weight:700;text-decoration:none">${esc(o.cta.label)}</a>` : ""}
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
  return { subject: o.subject, text, html };
}

export const mail = {
  signupCode: (code: string) =>
    page({
      subject: `Your Ajo code is ${code}`,
      heading: code,
      body: "This is your Ajo sign-up code. It expires in 10 minutes. If you did not ask for it, ignore this email.",
      foot: "Ajo will never ask you for this code.",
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
      subject: `${naira(o.amount)} for ${o.circle} is due in ${o.days} day${o.days > 1 ? "s" : ""}`,
      heading: `${naira(o.amount)} by ${o.due}.`,
      body: `Your contribution to ${o.circle}, cycle ${o.cycle}, is due in ${o.days} day${o.days > 1 ? "s" : ""}.`,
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
  joined: (o: { who: string; circle: string; url: string }) =>
    page({
      subject: `${o.who} joined ${o.circle}`,
      heading: `${o.who} is in.`,
      body: `${o.who} joined ${o.circle}.`,
      cta: { label: "Open the circle", url: o.url },
      foot: "You can turn these emails off in Settings.",
    }),
};
