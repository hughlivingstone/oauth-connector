import { Module } from "@nestjs/common";
import { ServerCoreModule } from "@oauth-vault/server";
import { PgBoss } from "pg-boss";
import type { ConstructorOptions } from "pg-boss";
import { PG_BOSS_FACTORY, RefreshWorkerService } from "./refresh-worker.service";

@Module({
  imports: [ServerCoreModule],
  providers: [
    RefreshWorkerService,
    {
      provide: PG_BOSS_FACTORY,
      useValue: (options: ConstructorOptions) => new PgBoss(options)
    }
  ]
})
export class WorkerModule {}
