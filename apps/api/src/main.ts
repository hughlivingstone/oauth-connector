import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import type { INestApplication } from "@nestjs/common";
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { AppModule } from "./app.module";
import { setupOpenApi } from "./openapi";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  if (process.env.DISABLE_OPENAPI !== "true") {
    setupOpenApi(app);
  }
  setupDashboardStatic(app);
  const config = app.get(ConfigService);
  await app.listen(config.getOrThrow<number>("PORT"));
}

void bootstrap();

function setupDashboardStatic(app: INestApplication): void {
  const dashboardDir = [
    resolve(process.cwd(), "apps/dashboard/dist"),
    resolve(process.cwd(), "../../apps/dashboard/dist")
  ].find((candidate) => existsSync(join(candidate, "index.html")));
  if (!dashboardDir) {
    return;
  }
  const indexFile = join(dashboardDir, "index.html");

  const express = app.getHttpAdapter().getInstance() as {
    use(handler: (request: any, response: any, next: () => void) => void): void;
  };

  express.use((request, response, next) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      next();
      return;
    }

    const path = request.path as string;
    if (
      path.startsWith("/v1/") ||
      path === "/health" ||
      path === "/docs" ||
      path === "/docs-json"
    ) {
      next();
      return;
    }

    const requested = resolve(dashboardDir, `.${decodeURIComponent(path)}`);
    const insideDashboard = !relative(dashboardDir, requested).startsWith("..");
    if (insideDashboard && existsSync(requested) && requested !== dashboardDir) {
      response.sendFile(requested);
      return;
    }

    response.sendFile(indexFile);
  });
}
