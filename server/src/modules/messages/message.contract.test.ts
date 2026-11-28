import { messageBodySchema, messageChannelSchema, messageHistoryQuerySchema, sendMessageSchema } from "@discord-clone/shared";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe("chat shared contracts", () => {
  const channel = { serverId: randomUUID(), channelId: randomUUID() };

  it("validates UUIDs, normalizes uppercase and rejects client-supplied author identity", () => {
    const input = { ...channel, clientMessageId: randomUUID(), body: "Hello" };
    expect(sendMessageSchema.parse({ ...input, channelId: channel.channelId.toUpperCase() })).toEqual(input);
    expect(messageChannelSchema.safeParse({ ...channel, channelId: "not-uuid" }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ ...input, authorId: randomUUID() }).success).toBe(false);
  });

  it("bounds Unicode text by code points and preserves whitespace", () => {
    expect(messageBodySchema.parse("  Xin chào 👋\n")).toBe("  Xin chào 👋\n");
    expect(messageBodySchema.safeParse("👋".repeat(2000)).success).toBe(true);
    for (const body of ["", "  \r\n", "👋".repeat(2001), "NUL\u0000", "unpaired\uD800"]) {
      expect(messageBodySchema.safeParse(body).success).toBe(false);
    }
  });

  it("accepts decimal BigInt cursors and a page size up to 100", () => {
    expect(messageHistoryQuerySchema.parse({ limit: "100", after: "0", through: "9223372036854775807" }))
      .toEqual({ limit: 100, after: "0", through: "9223372036854775807" });
    for (const query of [{ limit: "0" }, { limit: "101" }, { limit: ["1", "2"] }, { before: "1", after: "0" },
      { after: "9223372036854775808" }, { after: "-1" }, { after: "1.0" }, { through: "1_00" }, { unknown: "1" }]) {
      expect(messageHistoryQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});
