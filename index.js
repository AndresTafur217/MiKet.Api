import "dotenv/config";
import { createApp } from "./src/app.js";
import { pool } from "./src/db/pool.js";

const port = Number(process.env.PORT ?? 3000);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET debe estar configurado con al menos 32 caracteres.");
}
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT debe ser un entero entre 1 y 65535.");
}

const app = createApp();
const server = app.listen(port, () => {
  console.log(`MiKet API disponible en http://localhost:${port}`);
});

server.on("error", (error) => {
  console.error("No se pudo iniciar el servidor HTTP:", error);
  process.exitCode = 1;
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Cerrando MiKet API por ${signal}...`);
  const forceClose = setTimeout(() => server.closeAllConnections(), 10_000);
  forceClose.unref();
  try {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await pool.end();
  } catch (error) {
    console.error("No fue posible cerrar limpiamente MiKet API:", error);
    process.exitCode = 1;
  } finally {
    clearTimeout(forceClose);
  }
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
