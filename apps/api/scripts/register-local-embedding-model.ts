/**
 * register-local-embedding-model.ts —— PB07 (#8937)：在本地种子阶段（owner 角色）幂等登记
 * `embedding_models` 行（如 `('qwen3-embedding:0.6b', 'local-1', 1024)`），激活
 * `kg_enqueue_embedding()` 触发器、`kg_embedding_enqueue_all()` 存量补排与 1024 维 HNSW 索引。
 */
import { migrationConfig } from "../src/infrastructure/db/pg-config";
import { registerEmbeddingModel } from "../src/infrastructure/retrieval/register-embedding-model";
import { isCliEntry } from "./cli-entry";

export async function runRegisterLocalEmbeddingModel(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const model = (env.KERNEL_EMBEDDING_MODEL_ID ?? "qwen3-embedding:0.6b").trim();
  const version = (env.KERNEL_EMBEDDING_MODEL_VERSION ?? "local-1").trim();
  const dims = Number(env.KERNEL_EMBEDDING_DIMS ?? "1024");
  if (!model || !version) return;
  await registerEmbeddingModel(migrationConfig(), model, version, dims);
  console.log(`[register-local-embedding-model] registered (${model}, ${version}, ${String(dims)}d)`);
}

if (isCliEntry(import.meta.url)) {
  await runRegisterLocalEmbeddingModel();
}
