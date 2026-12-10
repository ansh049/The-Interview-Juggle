import { DomainError } from "../domain/schemas.js";
import { MongoRepository } from "./mongo-repository.js";
import type { Repository } from "./repository.js";
import { SqliteRepository } from "./sqlite-repository.js";

export async function createRepository(): Promise<Repository> {
  const adapter = (process.env.DB_ADAPTER ?? "sqlite").trim().toLowerCase();
  if (adapter === "sqlite") {
    const repo = new SqliteRepository(process.env.SQLITE_PATH);
    await repo.init();
    return repo;
  }
  if (adapter === "mongodb") {
    const repo = new MongoRepository(process.env.MONGODB_URI, process.env.MONGODB_DB_NAME);
    await repo.init();
    return repo;
  }
  throw new DomainError("VALIDATION_ERROR", `Unsupported DB_ADAPTER: ${adapter}`);
}
