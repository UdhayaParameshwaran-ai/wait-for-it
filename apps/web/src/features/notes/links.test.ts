import { describe, expect, it } from "vitest";
import { deleteLink, keyFromHash, noteLink, tokenFromHash, whatsappUrl } from "./links";

const origin = "https://app.example";
const id = "0193a000-0000-4000-8000-000000000001";
const key = "A".repeat(43);

describe("note links", () => {
  it("puts the key after the #, so it never reaches a server", () => {
    expect(noteLink(origin, id, key)).toBe(`https://app.example/n/${id}#${key}`);
    expect(new URL(noteLink(origin, id, key)).search).toBe("");
  });

  it("makes a separate private delete link", () => {
    expect(deleteLink(origin, id, key)).toBe(`https://app.example/notes/${id}/delete#${key}`);
  });

  it("reads the key back from a location hash", () => {
    expect(keyFromHash(`#${key}`)).toBe(key);
    expect(tokenFromHash(`#${key}`)).toBe(key);
  });

  it("refuses a hash that is missing, cut short or not a key", () => {
    for (const hash of ["", "#", "#short", `#${"A".repeat(44)}`, `#${"A".repeat(42)}!`]) {
      expect(keyFromHash(hash)).toBeNull();
    }
  });
});

describe("whatsappUrl", () => {
  it("opens WhatsApp with the message and link already typed in", () => {
    const url = new URL(whatsappUrl("Open this when the time comes", noteLink(origin, id, key)));
    expect(url.origin).toBe("https://wa.me");
    expect(url.searchParams.get("text")).toBe(
      `Open this when the time comes\n${noteLink(origin, id, key)}`,
    );
  });
});
