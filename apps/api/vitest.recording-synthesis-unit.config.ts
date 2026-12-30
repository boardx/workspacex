import { defineConfig } from "vitest/config";

// Pure domain + controller/use-case synthesis tests with in-memory ports (no PostgreSQL container required).
export default defineConfig({
  test: {
    include: [
      "tests/recording/transcription-synthesis-rounds-01-03.test.ts",
      "tests/recording/transcription-synthesis-rounds-04-06.test.ts",
      "tests/recording/transcription-synthesis-rounds-07-08.test.ts",
      "tests/recording/personal-transcription-synthesis.test.ts",
    ],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 15_000,
  },
});
