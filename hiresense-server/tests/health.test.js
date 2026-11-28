const { spawn } = require("child_process");
const net = require("net");
const path = require("path");
const request = require("supertest");

const mockGenerateContent = jest.fn();

jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

const SERVER_ENTRY = path.join(__dirname, "..", "index.js");

// dotenv never overrides a variable that is already set, so setting the key
// here (even to an empty string) keeps a developer's local .env out of the test.
const loadApp = (apiKey) => {
  process.env.GEMINI_API_KEY = apiKey;
  let app;
  jest.isolateModules(() => {
    app = require("../index");
  });
  return app;
};

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

// Starts the real server in a child process and resolves once it exits or
// prints its "running" line, whichever comes first.
const startServer = (env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_ENTRY], {
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.includes("Server running")) child.kill();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("exit", (code) => resolve({ code, stdout, stderr }));
  });

beforeEach(() => {
  mockGenerateContent.mockReset();
});

describe("GET /api/health", () => {
  test("returns ok without calling Gemini when a key is set", async () => {
    const res = await request(loadApp("test-key")).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("returns ok without calling Gemini when no key is set", async () => {
    const res = await request(loadApp("")).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });
});

describe("server startup", () => {
  test("exits with a readable error when GEMINI_API_KEY is empty", async () => {
    const { code, stdout, stderr } = await startServer({ GEMINI_API_KEY: "" });

    expect(code).toBe(1);
    expect(stderr).toContain("GEMINI_API_KEY");
    expect(stderr).toContain(".env");
    expect(stdout).not.toContain("Server running");
  });

  test("exits with a readable error when GEMINI_API_KEY is only whitespace", async () => {
    const { code, stderr } = await startServer({ GEMINI_API_KEY: "   " });

    expect(code).toBe(1);
    expect(stderr).toContain("GEMINI_API_KEY");
  });

  test("boots when GEMINI_API_KEY is set", async () => {
    const port = await getFreePort();

    const { stdout, stderr } = await startServer({
      GEMINI_API_KEY: "test-key",
      PORT: String(port),
    });

    expect(stdout).toContain(`Server running on http://localhost:${port}`);
    expect(stderr).not.toContain("GEMINI_API_KEY");
  });
});
