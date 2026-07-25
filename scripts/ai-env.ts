import { access } from "node:fs/promises";
import { resolve } from "node:path";

export async function loadLocalEnv() {
  for (const file of [".env.local", ".env"]) {
    const path = resolve(file);
    try {
      await access(path);
      process.loadEnvFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}
