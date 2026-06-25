import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module";
import { setupOpenApi } from "./openapi";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  setupOpenApi(app);
  const config = app.get(ConfigService);
  await app.listen(config.getOrThrow<number>("PORT"));
}

void bootstrap();
