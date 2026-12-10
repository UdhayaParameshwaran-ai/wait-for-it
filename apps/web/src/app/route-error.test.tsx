import { ErrorCode } from "@wfi/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../shared/api/client";
import { RouteError } from "./route-error";

function renderThrowing(error: unknown) {
  const router = createMemoryRouter([
    {
      path: "/",
      loader: () => {
        throw error;
      },
      element: <p>never shown</p>,
      errorElement: <RouteError />,
    },
  ]);
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("RouteError", () => {
  it("shows a plain message and the request id of a failed API call", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderThrowing(new ApiError(503, ErrorCode.ServiceUnavailable, "req-abc-12345"));
    expect(await screen.findByText(/can't reach wait for it/i)).toBeTruthy();
    expect(screen.getByText(/req-abc-12345/)).toBeTruthy();
  });

  it("never shows the text of an unexpected error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderThrowing(new Error("secret internal detail"));
    expect(await screen.findByRole("heading", { name: /something went wrong/i })).toBeTruthy();
    expect(screen.queryByText(/secret internal detail/)).toBeNull();
  });

  it("shows a not-found page for an unknown address", async () => {
    const router = createMemoryRouter(
      [{ path: "/", element: <p>home</p>, errorElement: <RouteError /> }],
      {
        initialEntries: ["/missing"],
      },
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<RouterProvider router={router} />);
    expect(await screen.findByText(/page not found/i)).toBeTruthy();
  });
});
