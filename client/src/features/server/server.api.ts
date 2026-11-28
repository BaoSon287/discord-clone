import type {
  CreateServerRequest,
  CreateCategoryRequest,
  CreateChannelRequest,
  ServerDetail,
  ServerDetailResponse,
  ServerSummary,
  UpdateChannelLayoutRequest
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
  return apiRequest<ServerDetailResponse>(`/api/servers/${serverId}`, {
    headers: authorization(token)
  });
}

export function writeChannelLayout(
  token: string,
  serverId: string,
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: CreateCategoryRequest | CreateChannelRequest | UpdateChannelLayoutRequest
) {
  return apiRequest<unknown>(`/api/servers/${serverId}/categories${path}`, {
    method,
    headers: authorization(token),
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}
