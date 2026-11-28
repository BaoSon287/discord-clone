import {
  invitePreviewSchema, inviteResponseSchema, joinRequestResponseSchema, joinServerResponseSchema, joinSettingsSchema,
  membersResponseSchema, pendingRequestsResponseSchema
} from "@discord-clone/shared";
import { apiRequest } from "../../services/apiClient";

function request(token: string, path: string, method = "GET", body?: object) {
  return apiRequest<unknown>(`/api/servers${path}`, {
    method, headers: { Authorization: `Bearer ${token}` },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

export async function joinServer(token: string, inviteCode: string) {
  return joinServerResponseSchema.parse(await request(token, "/join", "POST", { inviteCode }));
}

export async function previewInvite(token: string, inviteCode: string) {
  return invitePreviewSchema.parse(await request(token, "/invite/preview", "POST", { inviteCode }));
}

export async function getOwnJoinRequest(token: string, requestId: string) {
  return joinRequestResponseSchema.parse(await request(token, `/join-requests/${requestId}`));
}

export async function getInvite(token: string, serverId: string) {
  return inviteResponseSchema.parse(await request(token, `/${serverId}/invite`));
}

export async function regenerateInvite(token: string, serverId: string) {
  return inviteResponseSchema.parse(await request(token, `/${serverId}/invite/regenerate`, "POST"));
}

export async function getMembers(token: string, serverId: string) {
  return membersResponseSchema.parse(await request(token, `/${serverId}/members`));
}

export async function getPendingRequests(token: string, serverId: string) {
  return pendingRequestsResponseSchema.parse(await request(token, `/${serverId}/join-requests`));
}

export async function decideJoinRequest(token: string, serverId: string, requestId: string, decision: "approve" | "reject") {
  await request(token, `/${serverId}/join-requests/${requestId}/${decision}`, "POST");
}

export async function leaveServer(token: string, serverId: string) {
  await request(token, `/${serverId}/members/me`, "DELETE");
}

export async function moderateMember(token: string, serverId: string, memberId: string, action: "kick" | "ban") {
  const path = `/${serverId}/members/${memberId}`;
  if (action === "kick") await request(token, path, "DELETE");
  else await request(token, `${path}/ban`, "POST");
}

export async function updateJoinSettings(token: string, serverId: string, requiresApproval: boolean) {
  return joinSettingsSchema.parse(await request(token, `/${serverId}/join-settings`, "PATCH", { requiresApproval }));
}
