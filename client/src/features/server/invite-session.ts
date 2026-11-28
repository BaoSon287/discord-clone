import { inviteCodeSchema } from "@discord-clone/shared";

const storageKey = "pendingInviteCode";
const inviteFlowState = { returnToInvite: true } as const;

export function getInviteCode(): string {
  return sessionStorage.getItem(storageKey) ?? "";
}

export function clearInviteCode(): void {
  sessionStorage.removeItem(storageKey);
}

export function rememberInviteCode(value: string) {
  if (inviteCodeSchema.safeParse(value).success) {
    sessionStorage.setItem(storageKey, value);
    return inviteFlowState;
  }
  clearInviteCode();
}

export function inviteReturnState(state: unknown): { returnToInvite: true } | undefined {
  if (state && typeof state === "object" && "returnToInvite" in state && state.returnToInvite === true && getInviteCode()) {
    return inviteFlowState;
  }
}
