# Ajo on the Play Store

Ajo goes on the Play Store as a Trusted Web Activity: a small Android app that opens the real website full screen, so there is no second codebase to maintain. This folder holds everything that can be prepared before there is a Play account and a final web address.

## What needs a decision first

| Needed | Why it blocks |
|---|---|
| A Google Play developer account | Publishing needs one. A tutorial gives the fee as a one-time $25; confirm it on the sign-up page. |
| The final web address | The Android app is bound to one address. Moving later means a new app build and a new asset links file. |
| A licensed payments partner | A finance app showing real money needs one. Until then the listing must say test mode. |

Google's own guide: https://developers.google.com/codelabs/pwa-in-play

## Steps, once those exist

1. Put the final address in `apps/web/.env` as `VITE_SITE_URL`, and in `twa-manifest.json` here as `host`, `iconUrl`, `maskableIconUrl`, `webManifestUrl` and `fullScopeUrl`.
2. Build the app:
   ```
   npx @bubblewrap/cli init --manifest https://YOUR-ADDRESS/manifest.webmanifest
   npx @bubblewrap/cli build
   ```
   Bubblewrap offers to download Java and the Android tools itself. It makes a signing key: keep that file and its password somewhere safe, because losing it means losing the app's identity.
3. Get the signing key's fingerprint from Play Console, under App integrity, once you have uploaded the first build.
4. Copy `assetlinks.template.json` to `apps/web/public/.well-known/assetlinks.json`, replace the fingerprint and the package name, and deploy. This is what removes the browser bar from the top of the app.
5. Fill in the listing from the table below and submit for review.

## The listing

| Field | Value |
|---|---|
| App name | Ajo (change if the final name differs) |
| Short description | Group savings you can check, line by line. |
| Category | Finance |
| Feature graphic | `feature-graphic.png` (1024 by 500) |
| Icon | `apps/web/public/icons/icon-512.png` |
| Screenshots | `apps/web/public/img/store/phone-home.webp`, `phone-circle.webp` (convert to PNG if Play refuses WebP) |

Full description, ready to paste:

> Ajo is the savings circle you already know, with no wahala. Everyone pays a fixed amount. One person takes the whole pot each round, until everyone has had a turn.
>
> Reminders nobody has to send. A book every member can check, line by line. A pot that pays out exactly once. No loan, and no interest to pay back.
>
> Read it in English, Pidgin, Yorùbá, Igbo or Hausa.

Finance apps get extra review. Expect questions about licensing, and answer them truthfully. Do not list Ajo as handling real money before the partner is in place.

## What this does not do

Nothing here has been built or submitted. There is no Android package yet, because it would be bound to a temporary address and have to be redone.

Apple is a separate question. Its review can refuse apps that are little more than a website, and how it would treat Ajo has not been checked. On an iPhone today (iOS 16.4 or later), people add Ajo to their home screen from Safari, and phone alerts can work from there. That still needs testing on a real iPhone.
