import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadEnv } from "./env";

const schema = z.object({
  PORT: z.coerce.number().int().positive(),
  DATABASE_URL: z.string().url(),
});

describe("loadEnv", () => {
  it("returns typed settings when every value is valid", () => {
    const env = loadEnv(schema, { PORT: "3000", DATABASE_URL: "postgres://u:p@localhost:5432/db" });
    expect(env).toEqual({ PORT: 3000, DATABASE_URL: "postgres://u:p@localhost:5432/db" });
  });

  it("names every invalid or missing setting in one error, without values", () => {
    let message = "";
    try {
      loadEnv(schema, { PORT: "abc", SECRET_THING: "hunter2" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("PORT");
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("abc");
    expect(message).not.toContain("hunter2");
  });

  it("treats an empty setting as not set", () => {
    const schema = z.object({
      OPTIONAL: z.string().min(1).optional(),
      WITH_DEFAULT: z.string().default("x"),
    });
    expect(loadEnv(schema, { OPTIONAL: "", WITH_DEFAULT: "" })).toEqual({ WITH_DEFAULT: "x" });
  });
});
