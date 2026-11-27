import { describe, expect, it } from "vitest";
import { createServerRequestSchema } from "./server.js";

describe("createServerRequestSchema", () => {
  it("trims a Unicode server name and accepts an approved template", () => {
    expect(createServerRequestSchema.parse({ templateKey: "STUDY_GROUP", name: "\t  Nhóm học tập  \n" }))
      .toEqual({ templateKey: "STUDY_GROUP", name: "Nhóm học tập" });
  });

  it.each([2, 100])("accepts a normalized name of %i characters", (length) => {
    const name = "ấ".repeat(length);
    expect(createServerRequestSchema.parse({ templateKey: "GAMING", name: `  ${name}  ` }).name)
      .toBe(name);
  });

  it.each([1, 101])("rejects a normalized name of %i characters", (length) => {
    const name = `  ${"ấ".repeat(length)}  `;
    expect(createServerRequestSchema.safeParse({ templateKey: "GAMING", name }).success).toBe(false);
  });

  it("rejects unknown fields, invalid templates, and invalid normalized names", () => {
    expect(createServerRequestSchema.safeParse({ templateKey: "GAMING", name: "Server", ownerId: "x" }).success)
      .toBe(false);
    expect(createServerRequestSchema.safeParse({ templateKey: "UNKNOWN", name: "Server" }).success)
      .toBe(false);
    expect(createServerRequestSchema.safeParse({ templateKey: "GAMING", name: "   " }).success)
      .toBe(false);
  });
});
