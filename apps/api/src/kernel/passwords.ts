import { hash, verify } from "@node-rs/argon2";

const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, OPTIONS);
export const verifyPassword = (stored: string, input: string) => verify(stored, input);

// A real hash to compare against when the email is unknown, so timing doesn't reveal who has an account.
// Fixed, of a random value nobody kept. Making it on the spot cost a second check in one request, and on Workers
// that went over the CPU limit, so a mistyped email answered with a server error instead of "invalid".
const DUMMY = "$argon2id$v=19$m=19456,t=2,p=1$PtIb5EtWwSPgoJ2NQhNGDQ$Nh1+zTZGc0lyymv1LqCZNyg3cdlnilQ/eIlmgqtN/lM";
export const burnVerify = async (input: string) => {
  await verify(DUMMY, input);
};
