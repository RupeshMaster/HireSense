const request = require("supertest");

const mockGenerateContent = jest.fn();

jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

process.env.ANALYZE_TIMEOUT_MS = "100";
process.env.RATE_LIMIT_MAX = "1000";

const app = require("../index");
const { buildPdf } = require("./helpers/pdf");

const analyze = () =>
  request(app)
    .post("/api/analyze")
    .field("jobTitle", "React Developer")
    .attach("resume", buildPdf("Jane Doe - React developer"), {
      filename: "resume.pdf",
      contentType: "application/pdf",
    });

beforeAll(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

beforeEach(() => {
  mockGenerateContent.mockReset();
});

describe("POST /api/analyze timeout", () => {
  test("answers 504 and aborts the Gemini call when the analysis hangs", async () => {
    mockGenerateContent.mockReturnValue(new Promise(() => {}));
    const startedAt = Date.now();

    const res = await analyze();

    expect(res.status).toBe(504);
    expect(res.body.error).toMatch(/took too long/i);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    const { abortSignal } = mockGenerateContent.mock.calls[0][0].config;
    expect(abortSignal.aborted).toBe(true);
  });

  test("keeps serving other requests while an analysis hangs", async () => {
    mockGenerateContent.mockReturnValue(new Promise(() => {}));

    const [hung, health] = await Promise.all([
      analyze(),
      request(app).get("/api/health"),
    ]);

    expect(health.status).toBe(200);
    expect(hung.status).toBe(504);
  });

  test("leaves an analysis that finishes in time untouched", async () => {
    mockGenerateContent.mockResolvedValue({ text: "## Mock feedback" });

    const res = await analyze();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ feedback: "## Mock feedback" });
    const { abortSignal } = mockGenerateContent.mock.calls[0][0].config;
    expect(abortSignal.aborted).toBe(false);
  });

  test("still reports a Gemini failure as 500", async () => {
    mockGenerateContent.mockRejectedValue(new Error("quota exceeded"));

    const res = await analyze();

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "AI processing failed." });
  });
});
