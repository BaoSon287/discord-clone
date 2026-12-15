import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { arch, cpus, release, totalmem } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [out, countText, condition, runId] = process.argv.slice(2);
const clientCount = Number(countText);
assert([2, 4].includes(clientCount) && ["baseline", "delay"].includes(condition));
assert(/^s7-[a-z0-9-]+$/.test(runId));
const moduleRoot = resolve(process.env.WATCH_PILOT_TOOLS ?? ".");
const require = createRequire(join(moduleRoot, "package.json"));
const { chromium } = require("playwright");
const directory = resolve(out, runId);
await mkdir(directory);
const ui = "http://localhost:15176";
const apiUrl = "http://localhost:14306";
const video = "M7lc1UVf-VE";
const windowMs = 10_000;
const delay = condition === "delay" ? 75 : 0;
const manifest = {
  runId, source: "benchmark", player: "real-youtube", condition, clientsExpected: clientCount,
  delayPerDirectionMs: delay, windowMs, video, startedAt: new Date().toISOString(),
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  environment: {
    host: execFileSync("sysctl", ["-n", "hw.model"], { encoding: "utf8" }).trim(),
    os: execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim(),
    kernel: release(), architecture: arch(), processor: cpus()[0].model, logicalCpus: cpus().length,
    memoryBytes: totalmem(), node: process.version, playwright: require("playwright/package.json").version,
    livekit: "v1.13.11 (local Docker)", browserMode: "headless, autoplay allowed, background throttling disabled"
  },
  disposition: "started", actions: [], clients: []
};
const manifestPath = join(directory, "manifest.json");
const saveManifest = () => writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
await saveManifest();

async function api(path, token, payload) {
  const response = await fetch(apiUrl + "/api/" + path, {
    method: payload ? "POST" : "GET",
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(payload ? { "content-type": "application/json" } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("HTTP_" + response.status);
  return response.json();
}

async function account() {
  const id = randomUUID().replaceAll("-", "").slice(0, 12);
  const credentials = { email: id + "@example.test", password: randomUUID() };
  await api("auth/register", undefined, { ...credentials, username: "pilot_" + id });
  return (await api("auth/login", undefined, credentials)).accessToken;
}

const button = (client, name) => client.watch.getByRole("button", { name, exact: true });
const watchReady = (client) => client.watch.getByText("Đã nhận trạng thái phòng", { exact: true }).waitFor();
const players = [];
let browser;
let step = "setup";
async function open(token, serverId, index) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await context.addInitScript(({ token, ui }) => {
    if (location.origin === ui) sessionStorage.setItem("accessToken", token);
  }, { token, ui });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const sockets = [];
  await page.routeWebSocket(/ws:\/\/localhost:14306\/socket\.io\//, route => {
    const server = route.connectToServer();
    const binding = { route, server, watch: false, closed: false };
    sockets.push(binding);
    function forward(target, message) {
      const send = () => { if (!binding.closed) target.send(message); };
      if (delay && binding.watch) setTimeout(send, delay);
      else send();
    }
    route.onMessage(message => {
      if (typeof message === "string" && message.includes('"watch:clock"')) binding.watch = true;
      forward(server, message);
    });
    server.onMessage(message => forward(route, message));
    route.onClose((code, reason) => {
      binding.closed = true;
      server.close({ code, reason });
    });
    server.onClose((code, reason) => {
      binding.closed = true;
      route.close({ code, reason });
    });
  });
  await page.goto(ui + "/servers/" + serverId, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "General Voice", exact: true }).click();
  await page.getByText("Đã kết nối", { exact: true }).waitFor();
  return { page, sockets, index, watch: page.getByRole("region", { name: "Xem YouTube cùng nhau" }) };
}

async function record(client) {
  await client.watch.getByText("Ghi số liệu thí nghiệm", { exact: true }).click();
  await client.watch.getByRole("textbox", { name: "Mã lượt đo" }).fill(runId);
  await client.watch.getByRole("combobox", { name: "Nguồn dữ liệu" }).selectOption("benchmark");
  await button(client, "Bắt đầu ghi").click();
  client.recording = true;
}

function errorCode(error) {
  if (error?.name === "TimeoutError") return "BROWSER_TIMEOUT";
  if (/^HTTP_\d+$/.test(error?.message ?? "")) return error.message;
  return error instanceof Error ? error.name : "UNKNOWN_ERROR";
}

async function action(name, actor, operation) {
  const marker = { name, actor: actor.index, localEpochMs: Date.now(), status: "attempted" };
  manifest.actions.push(marker);
  const started = performance.now();
  try {
    await operation();
    marker.status = "dispatched";
  } catch (error) {
    marker.status = "driver-error";
    marker.reason = errorCode(error);
  }
  await sleep(Math.max(0, windowMs - (performance.now() - started)));
  await saveManifest();
  console.log(runId, name, marker.status, marker.reason ?? "");
}

async function capture(client) {
  const paths = {};
  if (!client.recording) return { index: client.index, status: "not-started" };
  const stop = button(client, "Dừng ghi");
  if (await stop.isVisible()) await stop.click();
  for (const format of ["json", "csv"]) {
    const waiting = client.page.waitForEvent("download", { timeout: 8000 });
    await button(client, "Xuất " + format.toUpperCase()).click();
    const download = await waiting;
    const path = join(directory, "client-" + client.index + "." + format);
    const raw = await readFile(await download.path());
    assert(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|[\w.-]+@[\w.-]+\.[a-zA-Z]{2,}/.test(raw.toString()));
    paths[format] = { file: basename(path), sha256: createHash("sha256").update(raw).digest("hex") };
    await writeFile(path, raw);
  }
  const rows = JSON.parse(await readFile(join(directory, paths.json.file), "utf8"));
  assert(rows.every(row => row.runId === runId && row.source === "benchmark" && row.clientId === rows[0].clientId));
  return { index: client.index, status: "exported", clientId: rows[0].clientId, rows: rows.length, ...paths };
}

try {
  browser = await chromium.launch({
    executablePath: process.env.WATCH_PILOT_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true, args: ["--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"]
  });
  manifest.environment.chrome = browser.version();
  const tokens = await Promise.all(Array.from({ length: clientCount }, account));
  const { server } = await api("servers", tokens[0], { name: "Watch Research", templateKey: "GAMING" });
  const { inviteCode } = await api("servers/" + server.id + "/invite", tokens[0]);
  for (const token of tokens.slice(1)) await api("servers/join", token, { inviteCode });
  step = "connect-voice";
  for (const [index, token] of tokens.entries()) players.push(await open(token, server.id, index + 1));
  const [host, peer, ...others] = players;
  step = "setup-party";
  await host.watch.getByRole("textbox", { name: "Link hoặc mã video YouTube" }).fill(video);
  await button(host, "Bắt đầu xem chung").click();
  await watchReady(host);
  for (const client of [peer, ...others]) {
    await button(client, "Tham gia phiên đang có").click();
    await watchReady(client);
  }
  step = "start-recorders";
  for (const client of players) await record(client);
  await sleep(7000);
  step = "actions";
  await action("PLAY", host, () => button(host, "Phát chung").click());
  await action("PAUSE", host, () => button(host, "Tạm dừng chung").click());
  await host.watch.getByRole("spinbutton", { name: "Vị trí (giây)" }).fill("20");
  await action("SEEK", host, () => button(host, "Tua đến vị trí").click());
  await button(host, "Phát chung").click();
  await sleep(3000);
  await button(peer, "Rời phiên xem").click();
  await sleep(1200);
  await action("LATE_JOIN", peer, () => button(peer, "Tham gia phiên đang có").click());
  await action("RECONNECT", peer, async () => {
    const ws = peer.sockets.findLast(binding => binding.watch && !binding.closed);
    assert(ws);
    ws.closed = true;
    await Promise.all([ws.route.close({ code: 1012 }), ws.server.close({ code: 1012 })]);
  });
  manifest.disposition = "actions-recorded";
} catch (error) {
  manifest.disposition = "interrupted";
  manifest.failure = { step, reason: errorCode(error) };
  console.log(runId, "interrupted", step, errorCode(error));
} finally {
  manifest.actionsFinishedAt = new Date().toISOString();
  const captures = await Promise.allSettled(players.map(capture));
  manifest.clients = captures.map((result, index) => result.status === "fulfilled" ? result.value :
    { index: players[index].index, status: "export-error", reason: errorCode(result.reason) });
  manifest.finishedAt = new Date().toISOString();
  await saveManifest();
  await browser?.close();
}
console.log(runId, manifest.disposition, manifest.clients.map(client => client.status).join(","));
if (manifest.disposition === "interrupted" || manifest.clients.some(client => client.status !== "exported")) process.exitCode = 1;
