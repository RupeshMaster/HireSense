const SETTINGS = [
  "PORT",
  "GEMINI_MODEL",
  "MAX_UPLOAD_MB",
  "RATE_LIMIT_WINDOW_MS",
  "RATE_LIMIT_MAX",
  "ANALYZE_TIMEOUT_MS",
  "ALLOWED_ORIGINS",
  "GEMINI_API_KEY",
];

// Every setting is set explicitly (empty unless overridden), because dotenv
// never overrides a variable that already exists; a local .env is ignored.
const loadConfig = (env = {}) => {
  SETTINGS.forEach((name) => {
    process.env[name] = env[name] ?? "";
  });
  let config;
  jest.isolateModules(() => {
    config = require("../config");
  });
  return config;
};

describe("config", () => {
  test("uses the documented defaults when nothing is set", () => {
    expect(loadConfig()).toEqual({
      hasGeminiApiKey: false,
      port: 5000,
      geminiModel: "gemini-2.5-flash",
      maxUploadMb: 5,
      rateLimitWindowMs: 15 * 60 * 1000,
      rateLimitMax: 10,
      analyzeTimeoutMs: 60 * 1000,
      allowedOrigins: ["http://localhost:5173"],
    });
  });

  test("reads every setting from the environment", () => {
    const config = loadConfig({
      PORT: "8080",
      GEMINI_MODEL: "gemini-test",
      MAX_UPLOAD_MB: "2",
      RATE_LIMIT_WINDOW_MS: "60000",
      RATE_LIMIT_MAX: "3",
      ANALYZE_TIMEOUT_MS: "1500",
      ALLOWED_ORIGINS: "https://a.example, https://b.example",
      GEMINI_API_KEY: "test-key",
    });

    expect(config).toEqual({
      hasGeminiApiKey: true,
      port: 8080,
      geminiModel: "gemini-test",
      maxUploadMb: 2,
      rateLimitWindowMs: 60000,
      rateLimitMax: 3,
      analyzeTimeoutMs: 1500,
      allowedOrigins: ["https://a.example", "https://b.example"],
    });
  });

  test.each(["abc", "0", "-5"])(
    "falls back to the default for the invalid number %p",
    (value) => {
      const config = loadConfig({
        PORT: value,
        MAX_UPLOAD_MB: value,
        RATE_LIMIT_MAX: value,
      });

      expect(config.port).toBe(5000);
      expect(config.maxUploadMb).toBe(5);
      expect(config.rateLimitMax).toBe(10);
    }
  );

  test("treats a blank API key as missing", () => {
    expect(loadConfig({ GEMINI_API_KEY: "   " }).hasGeminiApiKey).toBe(false);
  });
});
