import "dotenv/config";
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { loadConfig } from "./core/config/env.js";
import { MessageRepository } from "./modules/messages/message.repository.js";
import { attachMessageSocket } from "./modules/messages/message.socket.js";
import { RealtimeAccess } from "./modules/messages/realtime-access.js";
import { configuredLiveKit } from "./modules/voice/livekit.adapter.js";
import { VoiceRepository } from "./modules/voice/voice.repository.js";
import { VoiceService } from "./modules/voice/voice.service.js";
import { WatchAccess } from "./modules/watch/watch-access.js";
import { WatchService } from "./modules/watch/watch.service.js";
import { attachWatchSocket } from "./modules/watch/watch.socket.js";

const config = loadConfig();
const messages = new MessageRepository();
const realtimeAccess = new RealtimeAccess();
const liveKit = configuredLiveKit();
const voiceRepository = liveKit && new VoiceRepository();
const voice = liveKit && voiceRepository && new VoiceService(voiceRepository, liveKit, Date.now, realtimeAccess);
const watch = liveKit && voiceRepository && new WatchService(new WatchAccess(voiceRepository, liveKit), realtimeAccess);
const http = createServer(createApp({ clientOrigin: config.clientOrigin, messages, realtimeAccess, voice, watch }));
const io = attachMessageSocket(http, messages, realtimeAccess, config.clientOrigin);
attachWatchSocket(io, watch);
if (voice && watch) voice.onSessionEnded = (userId, sessionId) => watch.endVoice(userId, sessionId);
if (voice) {
  const revokeChat = realtimeAccess.onRevoked;
  const deleteChat = realtimeAccess.onChannelDeleted;
  const reconcile = () => void voice.reconcile().catch(() => console.warn("Voice reconciliation will retry"));
  realtimeAccess.onRevoked = (serverId, userId) => {
    revokeChat?.(serverId, userId);
    watch?.revokeUser(serverId, userId);
    voice.notifyUser(userId);
  };
  realtimeAccess.onChannelDeleted = (channel) => {
    deleteChat?.(channel);
    watch?.deleteChannel(channel.channelId);
    reconcile();
  };
  reconcile();
  const timer = setInterval(reconcile, 5_000);
  timer.unref();
  http.once("close", () => clearInterval(timer));
}
http.listen(config.port, () => {
  console.log(`Server running at http://localhost:${config.port}`);
});
