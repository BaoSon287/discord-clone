import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, getServerDetail, listServers } from "./server.api";

describe("server API client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the approved create payload and bearer token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ server: { id: "1" } }), {
      status: 201
    }));
    vi.stubGlobal("fetch", fetchMock);

    await createServer("token", { templateKey: "GAMING", name: "My Server" });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/servers",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer token" }),
        body: JSON.stringify({ templateKey: "GAMING", name: "My Server" })
      })
    );
  });

  it("uses membership-scoped list and detail endpoints", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ servers: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ server: { id: "server-1" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await listServers("token");
    await getServerDetail("token", "server-1");

    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:3000/api/servers");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("http://localhost:3000/api/servers/server-1");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer token" })
    }));
  });
});
