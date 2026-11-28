const request = require("supertest");

jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: jest.fn() },
  })),
}));

// dotenv never overrides a variable that is already set, so an empty value
// here selects the built-in default even if a local .env sets ALLOWED_ORIGINS.
const loadApp = (allowedOrigins) => {
  process.env.ALLOWED_ORIGINS = allowedOrigins;
  let app;
  jest.isolateModules(() => {
    app = require("../index");
  });
  return app;
};

const health = (app, origin) =>
  request(app).get("/api/health").set("Origin", origin);

describe("CORS", () => {
  test("allows the default local client origin", async () => {
    const res = await health(loadApp(""), "http://localhost:5173");

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  test("sends no CORS header to any other origin", async () => {
    const res = await health(loadApp(""), "https://evil.example");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  test("answers a preflight for /api/analyze from an allowed origin", async () => {
    const res = await request(loadApp(""))
      .options("/api/analyze")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "POST");

    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  test("reads a comma-separated list from ALLOWED_ORIGINS", async () => {
    const app = loadApp("https://app.example.com, https://staging.example.com");

    const first = await health(app, "https://app.example.com");
    const second = await health(app, "https://staging.example.com");
    const local = await health(app, "http://localhost:5173");

    expect(first.headers["access-control-allow-origin"]).toBe("https://app.example.com");
    expect(second.headers["access-control-allow-origin"]).toBe("https://staging.example.com");
    expect(local.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
