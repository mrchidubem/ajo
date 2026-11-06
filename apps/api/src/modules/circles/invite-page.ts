import type { InviteDto } from "@ajo/shared";
import { naira } from "../../kernel/money.js";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** What WhatsApp shows when someone pastes an invite: who is asking, how much, and what you get back. */
export function inviteCard(i: InviteDto | null) {
  if (!i) {
    return {
      title: "You've been invited to a savings circle on Ajo",
      description: "Group savings you can check, line by line. Open the link to see the circle.",
    };
  }
  const every = i.frequency === "weekly" ? "a week" : "a month";
  const rounds = i.frequency === "weekly" ? `${i.maxMembers} weeks` : `${i.maxMembers} months`;
  return {
    title: `${i.ownerName} wants you in ${i.name}`,
    description: `${naira(i.contributionMinor)} ${every} for ${rounds}. You receive ${naira(
      i.contributionMinor * i.maxMembers,
    )} once. ${i.members} of ${i.maxMembers} have joined.`,
  };
}

/** The ordinary page, with the card's words in its head, so a link preview works without running any script. */
export function withCard(shell: string, card: { title: string; description: string }, appUrl: string, path: string) {
  const title = esc(card.title);
  const description = esc(card.description);
  const image = `${appUrl}/img/invite-card.png`;
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Ajo" />`,
    `<meta property="og:url" content="${esc(`${appUrl}${path}`)}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Ajo: an invitation to a savings circle" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="robots" content="noindex" />`,
  ].join("\n    ");
  return shell
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/<meta name="description"[^>]*\/?>/, `<meta name="description" content="${description}" />`)
    .replace(/<meta property="og:[^>]*>\s*/g, "")
    .replace(/<meta name="twitter:[^>]*>\s*/g, "")
    .replace("</head>", `    ${tags}\n  </head>`);
}

/** No built website to dress up, as on an API-only server: the card still reads, and the link still goes on. */
export const bareShell = (url: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Ajo</title></head><body><a href="${esc(url)}">Open your invitation</a></body></html>`;
