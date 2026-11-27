import { z } from "zod";

/** The browser's security policy blocks eval, so in a browser the form checker is told never to try it (no
 * blocked-script report in the console). This runs before any schema is made, because index.ts exports it first.
 * The server keeps zod's faster path. */
export const checksWithoutEval = () => z.config({ jitless: true });
if (typeof document !== "undefined") checksWithoutEval();
