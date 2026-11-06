import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { b64u, encryptForPhone, fromB64u, vapidHeader } from "../../src/kernel/webpush.js";

describe("web push", () => {
  // the worked example in RFC 8291, appendix A: if these bytes match, every push service can read our messages
  it("encrypts exactly as the standard's own example does", async () => {
    const out = await encryptForPhone(
      new TextEncoder().encode("When I grow up, I want to be a watermelon"),
      fromB64u("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"),
      fromB64u("BTBZMqHH6r4Tts7J_aSIgg"),
      {
        salt: fromB64u("DGv6ra1nlYgDCS1FRnbzlw"),
        keys: {
          publicKey: fromB64u(
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
          ),
          privateKey: fromB64u("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
        },
      },
    );
    // the standard prints the two parts separately: 16 salt + 4 size + 1 length + 65 key = 86 bytes of header
    expect(b64u(out.slice(0, 86))).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    );
    expect(b64u(out.slice(86))).toBe("8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ");
  });

  it("uses a new salt and key every time, so two copies of a message look nothing alike", async () => {
    const phone = fromB64u("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4");
    const auth = fromB64u("BTBZMqHH6r4Tts7J_aSIgg");
    const message = new TextEncoder().encode("hello");
    const [a, b] = await Promise.all([encryptForPhone(message, phone, auth), encryptForPhone(message, phone, auth)]);
    expect(b64u(a)).not.toBe(b64u(b));
  });

  it("signs a claim a push service can verify, for that service only, for at most a day", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = privateKey.export({ format: "jwk" });
    const pub = publicKey.export({ format: "jwk" });
    const raw = new Uint8Array([4, ...fromB64u(pub.x!), ...fromB64u(pub.y!)]);
    const now = Date.UTC(2026, 10, 6);
    const header = await vapidHeader(
      "https://fcm.googleapis.com/fcm/send/abc",
      { publicKey: raw, privateKey: fromB64u(jwk.d!) },
      "https://ajo.example",
      now,
    );
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(b64u(raw));
    const [h, c, s] = jwt!.split(".") as [string, string, string];
    const claims = JSON.parse(new TextDecoder().decode(fromB64u(c)));
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe("https://ajo.example");
    expect(claims.exp - now / 1000).toBeLessThanOrEqual(86_400);
    const ok = createVerify("sha256")
      .update(`${h}.${c}`)
      .verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, fromB64u(s));
    expect(ok).toBe(true);
  });
});
