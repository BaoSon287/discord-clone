import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./core/config/env.js";

const config = loadConfig();
createApp({ clientOrigin: config.clientOrigin }).listen(config.port, () => {
  console.log(`Server running at http://localhost:${config.port}`);
});
