import { describe, expect, it } from "vitest";
import { describeDevice } from "./device-label";

const agents = {
  chromeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:135.0) Gecko/20100101 Firefox/135.0",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0",
};

describe("describeDevice", () => {
  it.each([
    [agents.chromeWindows, "Chrome on Windows"],
    [agents.edgeWindows, "Edge on Windows"],
    [agents.safariIphone, "Safari on iPhone"],
    [agents.chromeAndroid, "Chrome on Android"],
    [agents.firefoxMac, "Firefox on macOS"],
    [agents.firefoxLinux, "Firefox on Linux"],
  ])("names %s", (agent, label) => {
    expect(describeDevice(agent)).toBe(label);
  });

  it("falls back for missing or unknown agents", () => {
    expect(describeDevice(undefined)).toBe("Unknown device");
    expect(describeDevice("curl/8.0")).toBe("Unknown device");
  });
});
