import { randomBytes } from "node:crypto";

export const MAX_INVITE_CODE_ATTEMPTS = 5;

export function generateInviteCode(): string {
  return randomBytes(9).toString("base64url");
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined;
}

function isCodeTarget(target: unknown): boolean {
  return Array.isArray(target)
    ? target.length === 1 && target[0] === "inviteCode"
    : target === "Server_inviteCode_key" || target === "inviteCode";
}

export function isInviteCodeUniqueConstraintError(error: unknown): boolean {
  const record = asRecord(error);
  if (record?.code !== "P2002") return false;
  const meta = asRecord(record.meta);
  const adapter = asRecord(meta?.driverAdapterError);
  const cause = asRecord(adapter?.cause);
  const constraint = asRecord(cause?.constraint ?? meta?.constraint);
  return isCodeTarget(meta?.target) || isCodeTarget(constraint?.fields) || isCodeTarget(constraint?.index);
}
