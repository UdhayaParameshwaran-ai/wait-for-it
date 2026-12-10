import { drandQuicknet, parseExport, toBase64, type Beacon } from "@wfi/crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runOpener, safeFileName, type OpenerIO } from "./run";

const fixtures = new URL("../../../packages/crypto/fixtures/", import.meta.url);
const exportPath = new URL("export-v1.json", fixtures);
const secrets = JSON.parse(readFileSync(new URL("export-v1.secrets.json", fixtures), "utf8")) as {
  password: string;
  recoveryCode: string;
  beacon: Beacon;
};
const opensAt = new Date(
  parseExport(JSON.parse(readFileSync(exportPath, "utf8"))).timeShare.opensAt,
);

function io(overrides: Partial<OpenerIO> = {}) {
  const out = mkdtempSync(join(tmpdir(), "wfi-open-"));
  const messages: string[] = [];
  const prompts: string[] = [];
  const value: OpenerIO = {
    cwd: out,
    now: () => opensAt,
    fetchBeacon: async () => secrets.beacon,
    askSecret: async (prompt) => {
      prompts.push(prompt);
      return secrets.password;
    },
    log: (m) => messages.push(m),
    ...overrides,
  };
  return { io: value, out, messages, prompts };
}

describe("wfi-open", () => {
  it("opens an export with the vault password and writes the file", async () => {
    const t = io();
    expect(await runOpener([filePath()], t.io)).toBe(0);
    expect(readFileSync(join(t.out, "fixture.txt"), "utf8")).toBe("Wait For It export format v1");
    expect(t.prompts).toEqual(["Vault password: "]);
  });

  it("opens with the recovery code instead", async () => {
    const t = io({ askSecret: async () => secrets.recoveryCode });
    expect(await runOpener([filePath(), "--recovery-code"], t.io)).toBe(0);
    expect(readFileSync(join(t.out, "fixture.txt"), "utf8")).toBe("Wait For It export format v1");
  });

  it("uses a released time share without contacting drand", async () => {
    const timeShare = await drandQuicknet(async () => secrets.beacon).unlock(
      34426612,
      parseExport(JSON.parse(readFileSync(exportPath, "utf8"))).timeShare.locked,
      opensAt,
    );
    const t = io({
      fetchBeacon: async () => {
        throw new Error("network used");
      },
    });
    expect(await runOpener([filePath(), "--time-share", toBase64(timeShare)], t.io)).toBe(0);
  });

  it("says when the file can be opened if it is too early", async () => {
    const t = io({ now: () => new Date(opensAt.getTime() - 1000) });
    expect(await runOpener([filePath()], t.io)).toBe(2);
    expect(t.messages.join("\n")).toContain(opensAt.toISOString());
  });

  it("refuses a wrong password and writes nothing", async () => {
    const t = io({ askSecret: async () => "wrong" });
    expect(await runOpener([filePath()], t.io)).toBe(1);
    expect(t.messages.join("\n")).toMatch(/not correct/);
  });

  it("asks for something when no password was given", async () => {
    const t = io({ askSecret: async () => "" });
    expect(await runOpener([filePath()], t.io)).toBe(1);
    expect(t.messages.join("\n")).toBe("No vault password given.");
  });

  it("never overwrites an existing file", async () => {
    const t = io();
    writeFileSync(join(t.out, "fixture.txt"), "keep me");
    expect(await runOpener([filePath()], t.io)).toBe(1);
    expect(readFileSync(join(t.out, "fixture.txt"), "utf8")).toBe("keep me");
    expect(t.messages.join("\n")).toMatch(/already exists/);
  });

  it("explains its usage when called wrongly", async () => {
    const t = io();
    expect(await runOpener([], t.io)).toBe(64);
    expect(t.messages.join("\n")).toMatch(/Usage: wfi-open/);
  });
});

function filePath() {
  return fileURLToPath(exportPath);
}

describe("safeFileName", () => {
  it("keeps only a plain file name, so an export cannot write outside the chosen folder", () => {
    expect(safeFileName("../../.ssh/authorized_keys")).toBe("authorized_keys");
    expect(safeFileName("C:\\Windows\\evil.dll")).toBe("evil.dll");
    expect(safeFileName("a<b>:c?.txt")).toBe("a_b__c_.txt");
    expect(safeFileName("..")).toBe("opened-item");
    expect(safeFileName("")).toBe("opened-item");
  });
});
