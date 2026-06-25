import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { HealthResponseDto } from "./api-docs.dto";

@Controller()
@ApiTags("Health")
export class HealthController {
  @Get("/health")
  @ApiOperation({ summary: "Check API health" })
  @ApiOkResponse({ type: HealthResponseDto })
  health() {
    return { ok: true };
  }
}
