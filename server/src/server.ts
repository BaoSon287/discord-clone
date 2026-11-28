import "dotenv/config";
import { createServer } from "node:http";
import { createApp } from "./app.js";
import { loadConfig } from "./core/config/env.js";
import { MessageRepository } from "./modules/messages/message.repository.js";
import { attachMessageSocket } from "./modules/messages/message.socket.js";
import { RealtimeAccess } from "./modules/messages/realtime-access.js";

const config = loadConfig();
const messages = new MessageRepository();
const realtimeAccess = new RealtimeAccess();
const http = createServer(createApp({ clientOrigin: config.clientOrigin, messages, realtimeAccess }));
attachMessageSocket(http, messages, realtimeAccess, config.clientOrigin);
http.listen(config.port, () => {
  console.log(`Server running at http://localhost:${config.port}`);
});
