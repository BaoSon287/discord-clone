import { describe, expect, it } from "vitest";
import { inviteCodeSchema, joinServerRequestSchema, joinServerResponseSchema, joinSettingsSchema } from "./membership.js";

describe("invitation and membership contracts", () => {
  it.each(["short", "Abcdef123_-!", " Abcdef123_-", "Abcdef123_-BC"])("rejects a malformed invite code", (code) => {
    expect(inviteCodeSchema.safeParse(code).success).toBe(false);
  });

  it("accepts a case-sensitive URL-safe code and rejects caller identity or role fields", () => {
    const inviteCode = "Abcdef123_-Z";
    expect(joinServerRequestSchema.parse({ inviteCode })).toEqual({ inviteCode });
    for (const key of ["role", "ownerId", "userId", "serverId"]) {
      expect(joinServerRequestSchema.safeParse({ inviteCode, [key]: "MEMBER" }).success).toBe(false);
    }
    expect(joinServerRequestSchema.safeParse({ serverId: "a4692119-54b3-4a47-8ffd-e973e7bf1af1" }).success).toBe(false);
    expect(joinSettingsSchema.safeParse({ requiresApproval: "false" }).success).toBe(false);
    expect(joinSettingsSchema.safeParse({ requiresApproval: false, role: "ADMIN" }).success).toBe(false);
  });

  it("keeps pending responses limited to the request, server name and image", () => {
    const requestId = "a4692119-54b3-4a47-8ffd-e973e7bf1af1";
    const response = { status: "PENDING", requestId, server: { name: "MVP", imageUrl: null } };
    expect(joinServerResponseSchema.parse({ ...response, inviteCode: "Abcdef123_-Z", serverId: requestId })).toEqual(response);
    expect(joinServerResponseSchema.safeParse({ status: "JOINED", requestId }).success).toBe(false);
  });
});
