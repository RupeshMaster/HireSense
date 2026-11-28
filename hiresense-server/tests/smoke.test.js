const request = require("supertest");

const mockGenerateContent = jest.fn();

jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

process.env.GEMINI_MODEL = "test-model";

const app = require("../index");

beforeAll(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
});

beforeEach(() => {
  mockGenerateContent.mockReset();
});

describe("GET /api/test", () => {
  test("returns the model's reply as text", async () => {
    mockGenerateContent.mockResolvedValue({ text: "Hi there!" });

    const res = await request(app).get("/api/test");

    expect(res.status).toBe(200);
    expect(res.text).toBe("Hi there!");
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    expect(mockGenerateContent.mock.calls[0][0]).toMatchObject({
      model: "test-model",
      contents: [{ role: "user", parts: [{ text: "Say hi!" }] }],
    });
  });

  test("returns 500 with the reason when the model call fails", async () => {
    mockGenerateContent.mockRejectedValue(new Error("API key not valid"));

    const res = await request(app).get("/api/test");

    expect(res.status).toBe(500);
    expect(res.text).toBe("Test failed: API key not valid");
  });
});

describe("unknown routes", () => {
  test("return 404 without calling Gemini", async () => {
    const res = await request(app).get("/api/nope");

    expect(res.status).toBe(404);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });
});
