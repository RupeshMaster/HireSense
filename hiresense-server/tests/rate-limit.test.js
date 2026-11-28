const request = require("supertest");

jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: jest.fn() },
  })),
}));

// Each call loads a fresh copy of the app, with its own request counters.
const loadApp = (env) => {
  Object.assign(process.env, env);
  let app;
  jest.isolateModules(() => {
    app = require("../index");
  });
  return app;
};

// A request without a body is rejected with 400 but still counts.
const analyze = (app) => request(app).post("/api/analyze");

describe("POST /api/analyze rate limit", () => {
  test("answers the 11th request inside the window with 429 and Retry-After", async () => {
    const app = loadApp({ RATE_LIMIT_MAX: "10", RATE_LIMIT_WINDOW_MS: "900000" });

    for (let i = 0; i < 10; i += 1) {
      const res = await analyze(app);
      expect(res.status).toBe(400);
    }
    const limited = await analyze(app);

    expect(limited.status).toBe(429);
    expect(limited.body.error).toMatch(/too many analysis requests/i);
    const retryAfter = Number(limited.headers["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(900);
  });

  test("does not limit /api/health", async () => {
    const app = loadApp({ RATE_LIMIT_MAX: "2", RATE_LIMIT_WINDOW_MS: "900000" });

    await analyze(app);
    await analyze(app);
    expect((await analyze(app)).status).toBe(429);

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).get("/api/health");
      expect(res.status).toBe(200);
    }
  });

  test("reads the limit and the window from the environment", async () => {
    const app = loadApp({ RATE_LIMIT_MAX: "1", RATE_LIMIT_WINDOW_MS: "60000" });

    expect((await analyze(app)).status).toBe(400);
    const limited = await analyze(app);

    expect(limited.status).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeLessThanOrEqual(60);
  });
});
