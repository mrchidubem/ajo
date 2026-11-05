import { argon2idAsync } from "@noble/hashes/argon2.js";

// Stands in for @node-rs/argon2 on Workers, which can't load native modules (see "alias" in wrangler.jsonc).
// The same algorithm, settings and stored format, so a password set on one door works on the other.

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, "");
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

type Options = { memoryCost: number; timeCost: number; parallelism: number };

const derive = (password: string, salt: Uint8Array, o: Options, length: number) =>
  argon2idAsync(new TextEncoder().encode(password), salt, {
    m: o.memoryCost,
    t: o.timeCost,
    p: o.parallelism,
    dkLen: length,
  });

export async function hash(password: string, o: Options) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const out = await derive(password, salt, o, 32);
  return `$argon2id$v=19$m=${o.memoryCost},t=${o.timeCost},p=${o.parallelism}$${b64(salt)}$${b64(out)}`;
}

export async function verify(stored: string, password: string) {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(stored);
  if (!m) return false;
  const expected = unb64(m[5]!);
  const got = await derive(
    password,
    unb64(m[4]!),
    { memoryCost: +m[1]!, timeCost: +m[2]!, parallelism: +m[3]! },
    expected.length,
  );
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= expected[i]! ^ got[i]!;
  return difference === 0;
}
