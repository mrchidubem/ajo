import { hash, verify } from "@node-rs/argon2";

const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, OPTIONS);
export const verifyPassword = (stored: string, input: string) => verify(stored, input);

// A real hash to compare against when the email is unknown, so timing doesn't reveal who has an account.
let dummy: Promise<string> | undefined;
export const burnVerify = async (input: string) => {
  dummy ??= hashPassword("ajo-dummy-password-that-is-never-valid");
  await verify(await dummy, input);
};
