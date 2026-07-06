import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOKEN_REFRESH_LEAD_SECONDS,
  computeRefreshAfter
} from "../src";

describe("refresh schedule", () => {
  it("schedules refreshes 15 minutes before expiry by default", () => {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const refreshAfter = computeRefreshAfter(expiresAt);

    expect(expiresAt.getTime() - refreshAfter.getTime()).toBe(
      DEFAULT_TOKEN_REFRESH_LEAD_SECONDS * 1000
    );
  });

  it("supports a custom refresh lead", () => {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const refreshAfter = computeRefreshAfter(expiresAt, 30 * 60);

    expect(expiresAt.getTime() - refreshAfter.getTime()).toBe(30 * 60 * 1000);
  });
});
