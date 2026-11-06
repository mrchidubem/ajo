// Web Push by hand, with nothing but Web Crypto, so the same code runs on Node and on Workers.
// RFC 8291 encrypts the message for one phone, RFC 8188 packs it, RFC 8292 (VAPID) says who is sending.

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

export const b64u = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const fromB64u = (text: string) => {
  const raw = atob(
    text
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(text.length / 4) * 4, "="),
  );
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await subtle().importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await subtle().sign("HMAC", k, data as BufferSource));
}
/** HKDF, one block: every length used here is at most 32 bytes. */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, join(info, Uint8Array.of(1)))).slice(0, length);
}

/** A P-256 private key from its raw parts: `d`, and the uncompressed public point (0x04, x, y). */
function p256Jwk(d: Uint8Array, publicKey: Uint8Array) {
  return {
    kty: "EC",
    crv: "P-256",
    d: b64u(d),
    x: b64u(publicKey.slice(1, 33)),
    y: b64u(publicKey.slice(33, 65)),
    ext: true,
  };
}

export type ServerKeys = { publicKey: Uint8Array; privateKey: Uint8Array };

/** The message, readable only by the phone that holds the private half of p256dh. The test passes `salt` and `keys`. */
export async function encryptForPhone(
  message: Uint8Array,
  p256dh: Uint8Array,
  auth: Uint8Array,
  fixed?: { salt: Uint8Array; keys: ServerKeys },
) {
  const salt = fixed?.salt ?? globalThis.crypto.getRandomValues(new Uint8Array(16));
  let serverPublic: Uint8Array;
  let serverPrivate: CryptoKey;
  if (fixed) {
    serverPublic = fixed.keys.publicKey;
    serverPrivate = await subtle().importKey(
      "jwk",
      p256Jwk(fixed.keys.privateKey, fixed.keys.publicKey),
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"],
    );
  } else {
    const pair = (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ])) as CryptoKeyPair;
    serverPublic = new Uint8Array((await subtle().exportKey("raw", pair.publicKey)) as ArrayBuffer);
    serverPrivate = pair.privateKey;
  }
  const phone = await subtle().importKey(
    "raw",
    p256dh as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: phone }, serverPrivate, 256));

  const ikm = await hkdf(auth, shared, join(enc.encode("WebPush: info\0"), p256dh, serverPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await subtle().importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  // 0x02 says this is the last record, and only record
  const sealed = new Uint8Array(
    await subtle().encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource },
      key,
      join(message, Uint8Array.of(2)) as BufferSource,
    ),
  );
  const recordSize = Uint8Array.of(0, 0, 16, 0); // 4096
  return join(salt, recordSize, Uint8Array.of(serverPublic.length), serverPublic, sealed);
}

/** "Authorization: vapid ..." for one push service, signed with Ajo's key and good for 12 hours. */
export async function vapidHeader(endpoint: string, keys: ServerKeys, subject: string, now = Date.now()) {
  const header = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(
    enc.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(now / 1000) + 12 * 3600,
        sub: subject,
      }),
    ),
  );
  const key = await subtle().importKey(
    "jwk",
    p256Jwk(keys.privateKey, keys.publicKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await subtle().sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`) as BufferSource),
  );
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${b64u(keys.publicKey)}`;
}
