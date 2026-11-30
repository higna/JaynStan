import { createLogger, defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const viteLogger = createLogger();
const logger = Object.create(viteLogger);
logger.error = (message, options) => {
  const errorCode = options?.error?.code;
  const isSocketTimeout = message.includes("ws proxy error:")
    && ["ECONNABORTED", "ETIMEDOUT"].includes(errorCode);
  if (isSocketTimeout) {
    viteLogger.warn("[vite] Socket.IO proxy timed out; the client will reconnect.", { timestamp: true });
    return;
  }
  viteLogger.error(message, options);
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, "");
  const serverPort = env.SERVER_PORT || "2500";
  const clientPort = Number(env.CLIENT_PORT || 2000);

  return {
    plugins: [react(), tailwindcss()],
    customLogger: logger,
    envDir: rootDir,
    server: {
      port: clientPort,
      strictPort: true,
      proxy: {
        "/api": `http://localhost:${serverPort}`,
        "/socket.io": { target: `http://localhost:${serverPort}`, ws: true },
      },
    },
    preview: {
      port: clientPort,
      strictPort: true,
    },
  };
});
