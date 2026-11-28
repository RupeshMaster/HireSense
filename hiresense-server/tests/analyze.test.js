const request = require("supertest");

const mockGenerateContent = jest.fn();

jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

// Pin the limits so a developer's local .env cannot change what the tests expect.
process.env.MAX_UPLOAD_MB = "5";
process.env.RATE_LIMIT_MAX = "1000";

const app = require("../index");
const { buildPdf } = require("./helpers/pdf");

const MB = 1024 * 1024;

const analyze = (file, { field = "resume", filename = "resume.pdf" } = {}) =>
  request(app)
    .post("/api/analyze")
    .field("jobTitle", "React Developer")
    .attach(field, file, { filename, contentType: "application/pdf" });

beforeAll(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

beforeEach(() => {
  mockGenerateContent.mockReset();
  mockGenerateContent.mockResolvedValue({ text: "## Mock feedback" });
});

describe("POST /api/analyze upload validation", () => {
  test("analyzes a valid PDF under the size limit", async () => {
    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body.feedback).toBe("## Mock feedback");
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
    const prompt = mockGenerateContent.mock.calls[0][0].contents[0].parts[0].text;
    expect(prompt).toContain("Jane Doe - React developer");
  });

  test("parses PDFs small enough to come from Node's shared buffer pool", async () => {
    const names = ["Jane Doe", "John Smith", "Priya Patel"];

    for (const name of names) {
      const pdf = buildPdf(`${name} - React developer`);
      expect(pdf.length).toBeLessThan(Buffer.poolSize / 2);

      const res = await analyze(pdf);

      expect(res.status).toBe(200);
      const prompt = mockGenerateContent.mock.lastCall[0].contents[0].parts[0].text;
      expect(prompt).toContain(`${name} - React developer`);
    }
  });

  test("rejects a non-PDF file renamed to .pdf with 400", async () => {
    const res = await analyze(Buffer.from("just some plain text"));

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not a readable PDF/i);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects an empty file with 400", async () => {
    const res = await analyze(Buffer.alloc(0));

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not a readable PDF/i);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a file with a PDF header but a corrupt body with 400", async () => {
    const res = await analyze(Buffer.from("%PDF-1.4\nthis is not a real document"));

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not a readable PDF/i);
    expect(res.body.error).not.toMatch(/Invalid PDF structure/);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a PDF that contains no text with 400", async () => {
    const res = await analyze(buildPdf(""));

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no readable text/i);
    expect(res.body.error).toMatch(/scanned/i);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a 6 MB PDF with 400 and names the limit", async () => {
    const oversized = Buffer.concat([
      buildPdf("Jane Doe - React developer"),
      Buffer.alloc(6 * MB),
    ]);

    const res = await analyze(oversized);

    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body.error).toMatch(/too large/i);
    expect(res.body.error).toContain("5 MB");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a file sent under the wrong field name with 400", async () => {
    const res = await analyze(buildPdf("Jane Doe"), { field: "cv" });

    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body.error).toMatch(/"resume" field/);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("still returns 400 when no file is uploaded", async () => {
    const res = await request(app)
      .post("/api/analyze")
      .field("jobTitle", "React Developer");

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Resume file missing or not uploaded.");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });
});

describe("POST /api/analyze job field validation", () => {
  const analyzeWith = (fields) => {
    const req = request(app).post("/api/analyze");
    Object.entries(fields).forEach(([name, value]) => req.field(name, value));
    return req.attach("resume", buildPdf("Jane Doe - React developer"), {
      filename: "resume.pdf",
      contentType: "application/pdf",
    });
  };

  test("rejects a missing jobTitle with 400", async () => {
    const res = await analyzeWith({ jobDesc: "Build React apps" });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/jobTitle is required/);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a jobTitle that is only whitespace with 400", async () => {
    const res = await analyzeWith({ jobTitle: "   " });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/jobTitle is required/);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a jobTitle over 200 characters with 400", async () => {
    const res = await analyzeWith({ jobTitle: "a".repeat(201) });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/jobTitle must be at most 200 characters/);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a jobDesc over 20,000 characters with 400", async () => {
    const res = await analyzeWith({
      jobTitle: "React Developer",
      jobDesc: "a".repeat(20001),
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/jobDesc must be at most 20000 characters/);
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a jobDesc too large for the upload parser with 400 naming the field", async () => {
    const res = await analyzeWith({
      jobTitle: "React Developer",
      jobDesc: "a".repeat(2 * MB),
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("jobDesc is too long.");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  test("rejects a request without a body with 400", async () => {
    const res = await request(app).post("/api/analyze");

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/jobTitle is required/);
  });

  test("validates the job fields before reading the file", async () => {
    const res = await request(app)
      .post("/api/analyze")
      .field("jobTitle", "")
      .attach("resume", Buffer.from("not a pdf"), {
        filename: "resume.pdf",
        contentType: "application/pdf",
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/jobTitle is required/);
  });

  test("accepts the longest allowed values and trims the title", async () => {
    const res = await analyzeWith({
      jobTitle: `  ${"a".repeat(200)}  `,
      jobDesc: "b".repeat(20000),
    });

    expect(res.status).toBe(200);
    const prompt = mockGenerateContent.mock.lastCall[0].contents[0].parts[0].text;
    expect(prompt).toContain(`Job Title: "${"a".repeat(200)}"`);
    expect(prompt).toContain("b".repeat(20000));
  });

  test("still treats jobDesc as optional", async () => {
    const res = await analyzeWith({ jobTitle: "React Developer" });

    expect(res.status).toBe(200);
    const prompt = mockGenerateContent.mock.lastCall[0].contents[0].parts[0].text;
    expect(prompt).toContain("Job Description: N/A");
  });
});

describe("POST /api/analyze structured output", () => {
  const analysis = {
    score: 82,
    summary: ["Strong React background", "Five years of experience", "No testing tools listed"],
    feedback: ["Projects are described clearly", "Skills section is too long"],
    suggestions: ["Add Jest and React Testing Library", "Quantify the impact of each project"],
  };
  const emptySections = { summary: [], feedback: [], suggestions: [] };

  test("returns the score, the sections and Markdown for a well-formed reply", async () => {
    mockGenerateContent.mockResolvedValue({ text: JSON.stringify(analysis) });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body.score).toBe(82);
    expect(res.body.sections).toEqual({
      summary: analysis.summary,
      feedback: analysis.feedback,
      suggestions: analysis.suggestions,
    });
    expect(res.body.feedback).toBe(
      [
        "## Executive Summary",
        "",
        "- Strong React background",
        "- Five years of experience",
        "- No testing tools listed",
        "",
        "## Detailed Feedback",
        "",
        "- Projects are described clearly",
        "- Skills section is too long",
        "",
        "## Suggestions",
        "",
        "- Add Jest and React Testing Library",
        "- Quantify the impact of each project",
      ].join("\n")
    );
  });

  test("accepts a reply wrapped in a Markdown code fence", async () => {
    mockGenerateContent.mockResolvedValue({
      text: `Here is the analysis:\n\`\`\`json\n${JSON.stringify(analysis, null, 2)}\n\`\`\``,
    });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body.score).toBe(82);
    expect(res.body.sections.summary).toEqual(analysis.summary);
  });

  test("falls back to the model's prose when the reply is not JSON", async () => {
    const prose = "## Summary\n\n- Good match overall\n- Add more detail";
    mockGenerateContent.mockResolvedValue({ text: prose });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ feedback: prose, score: null, sections: emptySections });
  });

  test("falls back when the JSON is cut off", async () => {
    const truncated = JSON.stringify(analysis).slice(0, 60);
    mockGenerateContent.mockResolvedValue({ text: truncated });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ feedback: truncated, score: null, sections: emptySections });
  });

  test.each([
    ["above 100", 140],
    ["negative", -5],
    ["a string", "82"],
    ["missing", undefined],
  ])("drops the score and the sections when the score is %s", async (label, score) => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({ ...analysis, score }),
    });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body.score).toBeNull();
    expect(res.body.sections).toEqual(emptySections);
    expect(res.body.feedback).toContain("- Strong React background");
    expect(res.body.feedback).not.toContain("{");
  });

  test("drops the score when a section is empty and renders the remaining ones", async () => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({ ...analysis, suggestions: [] }),
    });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body.score).toBeNull();
    expect(res.body.sections).toEqual(emptySections);
    expect(res.body.feedback).toContain("## Detailed Feedback");
    expect(res.body.feedback).not.toContain("## Suggestions");
  });

  test("returns the raw reply when the JSON has nothing usable", async () => {
    const reply = JSON.stringify({ error: "cannot analyse" });
    mockGenerateContent.mockResolvedValue({ text: reply });

    const res = await analyze(buildPdf("Jane Doe - React developer"));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ feedback: reply, score: null, sections: emptySections });
  });

  test("asks for JSON and keeps the original instructions in the prompt", async () => {
    await analyze(buildPdf("Jane Doe - React developer"));

    const prompt = mockGenerateContent.mock.lastCall[0].contents[0].parts[0].text;
    expect(prompt).toContain("A 3-bullet executive summary of the resume match");
    expect(prompt).toContain("A detailed, bullet-pointed resume feedback");
    expect(prompt).toContain("Suggestions to better match this:");
    expect(prompt).toContain("single JSON object");
    expect(prompt).toContain('"score"');
    expect(prompt).not.toContain("Return results in Markdown format.");
  });
});
