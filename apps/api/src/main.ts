import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module";
import { setupOpenApi } from "./openapi";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  if (process.env.DISABLE_OPENAPI !== "true") {
    setupOpenApi(app);
  }
  const config = app.get(ConfigService);
  await app.listen(config.getOrThrow<number>("PORT"));
}

void bootstrap();
