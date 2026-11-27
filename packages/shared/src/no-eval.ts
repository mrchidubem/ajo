import { z } from "zod";

/** The browser's security policy blocks eval, so the form checker is told never to try it (no console noise,
 * no blocked-script report). The server keeps zod's faster path. */
export const checksWithoutEval = () => z.config({ jitless: true });
