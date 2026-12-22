import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { baseHeaders, contentSecurityPolicy } from "../security-headers";

const directive = (policy: string, name: string) =>
  policy
    .split("; ")
    .find((d) => d.startsWith(`${name} `))
    ?.split(" ")
    .slice(1);

describe("the web security policy", () => {
  it("lets pages talk only to us, the given file storage and drand", () => {
    const connect = directive(contentSecurityPolicy("https://files.example"), "connect-src")!;
    expect(connect.slice(0, 2)).toEqual(["'self'", "https://files.example"]);
    expect(connect.slice(2).length).toBeGreaterThan(0);
    for (const relay of connect.slice(2)) expect(relay).toMatch(/^https:\/\/.*drand/);
  });

  it("allows no inline or foreign scripts, and no framing", () => {
    const policy = contentSecurityPolicy("https://files.example");
    expect(directive(policy, "script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(policy).not.toContain("unsafe-inline");
    expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
  });

  it("is what the production web server sends, with the storage address filled in when it starts", () => {
    const caddyfile = readFileSync("../../infra/web/Caddyfile", "utf8");
    const policy = contentSecurityPolicy("{$STORAGE_ORIGIN}");
    expect(caddyfile).toContain(`Content-Security-Policy "${policy}"`);
    for (const [name, value] of Object.entries(baseHeaders))
      expect(caddyfile).toContain(`${name} "${value}"`);
  });
});
