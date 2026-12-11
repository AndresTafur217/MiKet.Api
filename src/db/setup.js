import "dotenv/config";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pool } from "./pool.js";

const schemaPath = fileURLToPath(new URL("./schema.sql", import.meta.url));

try {
  const schema = await readFile(schemaPath, "utf8");
  await pool.query(schema);
  console.log("Esquema y datos SQL de demostración de MiKet creados o actualizados correctamente.");
} catch (error) {
  console.error("No fue posible inicializar la base de datos:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
