import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { RefreshWorkerService } from "./refresh-worker.service";
import { WorkerModule } from "./worker.module";

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  const worker = app.get(RefreshWorkerService);

  const shutdown = async (signal: string) => {
    console.log(`received ${signal}, shutting down worker`);
    await app.close();
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await worker.start();
}

void main().catch((error) => {
  console.error("worker failed to start", error);
  process.exit(1);
});
