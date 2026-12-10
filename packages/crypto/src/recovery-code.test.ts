import { describe, expect, it } from "vitest";
import { fromHex, toHex } from "./encoding";
import { InvalidRecoveryCodeError } from "./errors";
import { encodeRecoveryCode, generateRecoveryCode, parseRecoveryCode } from "./recovery-code";

const FORMAT = /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

describe("recovery code", () => {
  it("is 128 random bits shown as 7 groups of 4 easy-to-read characters", async () => {
    const { code, secret } = await generateRecoveryCode();
    expect(code).toMatch(FORMAT);
    expect(secret).toHaveLength(16);
    expect((await generateRecoveryCode()).code).not.toBe(code);
  });

  it("reads back to the same bits, forgiving case, spacing and look-alike letters", async () => {
    const secret = fromHex("00ff10ee20dd30cc40bb50aa60997088");
    const code = await encodeRecoveryCode(secret);
    const typed = code.toLowerCase().replaceAll("-", " ").replaceAll("0", "o").replaceAll("1", "l");
    expect(toHex(await parseRecoveryCode(typed))).toBe(toHex(secret));
  });

  it("catches a mistyped character", async () => {
    const code = await encodeRecoveryCode(fromHex("0123456789abcdef0123456789abcdef"));
    const chars = code.replaceAll("-", "").split("");
    for (let i = 0; i < chars.length; i++) {
      const changed = [...chars];
      changed[i] = ALPHABET[(ALPHABET.indexOf(chars[i]!) + 1) % 32]!;
      await expect(parseRecoveryCode(changed.join(""))).rejects.toBeInstanceOf(
        InvalidRecoveryCodeError,
      );
    }
  });

  it("refuses codes of the wrong length or with letters it never uses", async () => {
    await expect(parseRecoveryCode("ABCD-EFGH")).rejects.toBeInstanceOf(InvalidRecoveryCodeError);
    const { code } = await generateRecoveryCode();
    await expect(parseRecoveryCode(code.replace(/^./, "U"))).rejects.toBeInstanceOf(
      InvalidRecoveryCodeError,
    );
  });
});
