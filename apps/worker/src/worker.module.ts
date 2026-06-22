import { Module } from "@nestjs/common";
import { ServerCoreModule } from "@oauth-vault/server";
import type { ConstructorOptions } from "pg-boss";
import { PG_BOSS_FACTORY, RefreshWorkerService } from "./refresh-worker.service";

const importEsm = new Function(
  "specifier",
  "return import(specifier)"
) as (specifier: string) => Promise<typeof import("pg-boss")>;

@Module({
  imports: [ServerCoreModule],
  providers: [
    RefreshWorkerService,
    {
      provide: PG_BOSS_FACTORY,
      useFactory: async () => {
        const { PgBoss } = await importEsm("pg-boss");
        return (options: ConstructorOptions) => new PgBoss(options);
      }
    }
  ]
})
export class WorkerModule {}
