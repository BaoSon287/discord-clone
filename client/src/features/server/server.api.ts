import type {
  CreateServerRequest,
  ServerDetail,
  ServerSummary
} from "@discord-clone/shared";
import { apiRequest } from "../../services/apiClient";

function authorization(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export function createServer(token: string, input: CreateServerRequest) {
  return apiRequest<{ server: ServerDetail }>("/api/servers", {
    method: "POST",
    headers: authorization(token),
    body: JSON.stringify(input)
  });
}

export function listServers(token: string) {
  return apiRequest<{ servers: ServerSummary[] }>("/api/servers", {
    headers: authorization(token)
  });
}

export function getServerDetail(token: string, serverId: string) {
  return apiRequest<{ server: ServerDetail }>(`/api/servers/${serverId}`, {
    headers: authorization(token)
  });
}
