import { describe, expect, it } from "vitest";
import { createCategoryRequestSchema, createChannelRequestSchema, createServerRequestSchema, updateChannelLayoutRequestSchema } from "./server.js";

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

describe("channel management contracts", () => {
  it("trims names, accepts 1–100 Unicode code points and rejects unpersistable names", () => {
    expect(createCategoryRequestSchema.parse({ name: "  Ă  " })).toEqual({ name: "Ă" });
    expect(createChannelRequestSchema.parse({ name: "🎙".repeat(100), type: "VOICE" }).name).toBe("🎙".repeat(100));
    for (const name of ["   ", "🎙".repeat(101), "Tên\u0000kênh"]) {
      expect(createCategoryRequestSchema.safeParse({ name }).success).toBe(false);
    }
  });

  it("allows a nonempty patch with position zero while keeping type and scope immutable", () => {
    expect(updateChannelLayoutRequestSchema.parse({ position: 0 })).toEqual({ position: 0 });
    expect(updateChannelLayoutRequestSchema.parse({ name: " Tên kênh ", position: 1 })).toEqual({ name: "Tên kênh", position: 1 });
    for (const input of [{}, { position: -1 }, { position: 1.5 }, { name: "Kênh", type: "TEXT" }, { name: "Kênh", ownerId: "owner" }]) {
      expect(updateChannelLayoutRequestSchema.safeParse(input).success).toBe(false);
    }
  });
});
