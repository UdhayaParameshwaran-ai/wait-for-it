import { describe, expect, it } from "vitest";
import { httpDrand } from "./drand";

const reply = (status: number, body: unknown) => async () =>
  new Response(JSON.stringify(body), { status });

describe("httpDrand", () => {
  it("reads the latest round from a relay", async () => {
    expect(await httpDrand(["https://a"], reply(200, { round: 42 })).latestRound()).toBe(42);
  });

  it("tries the next relay when one fails or answers nonsense", async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: string) => {
      calls.push(url);
      if (url.startsWith("https://a")) throw new Error("down");
      if (url.startsWith("https://b")) return new Response("{}", { status: 200 });
      return new Response(JSON.stringify({ round: 7 }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await httpDrand(["https://a", "https://b", "https://c"], fetchFn).latestRound()).toBe(7);
    expect(calls).toHaveLength(3);
  });

  it("fails when no relay works", async () => {
    await expect(httpDrand(["https://a"], reply(503, {})).latestRound()).rejects.toThrow(/503/);
    await expect(httpDrand([], reply(200, {})).latestRound()).rejects.toThrow(/no relays/);
  });
});
