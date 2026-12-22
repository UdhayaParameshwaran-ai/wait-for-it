import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { infoRoutes } from "./info-routes";

function open(path: string) {
  const router = createMemoryRouter(infoRoutes, { initialEntries: [path] });
  return render(<RouterProvider router={router} />).container;
}

afterEach(cleanup);

describe("the public pages", () => {
  it.each([
    ["/how-locks-work", "How locks work"],
    ["/terms", "Terms"],
    ["/privacy", "Privacy"],
  ])("%s opens without an account and links to the others from its footer", (path, title) => {
    open(path);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    const footer = within(screen.getByRole("contentinfo"));
    expect(footer.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/how-locks-work",
      "/terms",
      "/privacy",
    ]);
  });

  it("says plainly that we hold a backup piece, when we use it, and what nobody can recover", () => {
    const text = open("/how-locks-work").textContent;
    expect(text).toContain("backup piece");
    expect(text).toContain("cannot promise that an item can never be opened early");
    expect(text).toMatch(/emergency/i);
    expect(text).toMatch(/drand/);
    expect(text).toMatch(/nobody can recover/i);
  });

  it("marks the terms and privacy pages as drafts until they have been checked", () => {
    for (const path of ["/terms", "/privacy"]) {
      open(path);
      expect(screen.getByRole("note").textContent).toMatch(/draft/i);
      cleanup();
    }
  });

  it("tells people about every outside service their browser or data touches", () => {
    const text = open("/privacy").textContent;
    for (const party of ["drand", "Google", "email provider", "storage"])
      expect(text).toContain(party);
  });
});
