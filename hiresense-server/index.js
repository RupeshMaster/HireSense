const express = require("express");
const cors = require("cors");
const multer = require("multer");
const { rateLimit } = require("express-rate-limit");
const fs = require("fs");
const pdfParse = require("pdf-parse");
const { GoogleGenAI } = require("@google/genai");
const config = require("./config");
const { parseAnalysis } = require("./analysis");

const app = express();
app.use(cors({ origin: config.allowedOrigins }));
app.use(express.json());

const ai = new GoogleGenAI({}); // Automatically picks GEMINI_API_KEY from .env
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024 },
});

const PDF_MAGIC = Buffer.from("%PDF-");
const NOT_A_PDF_MESSAGE =
  "The uploaded file is not a readable PDF. Please upload your resume as a PDF.";

const isPdf = (buffer) =>
  buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);

const JOB_TITLE_MAX_LENGTH = 200;
const JOB_DESC_MAX_LENGTH = 20000;

const validateJobFields = ({ jobTitle, jobDesc }) => {
  const title = typeof jobTitle === "string" ? jobTitle.trim() : "";
  if (!title) {
    return "jobTitle is required.";
  }
  if (title.length > JOB_TITLE_MAX_LENGTH) {
    return `jobTitle must be at most ${JOB_TITLE_MAX_LENGTH} characters.`;
  }
  if (jobDesc !== undefined && typeof jobDesc !== "string") {
    return "jobDesc must be a single text value.";
  }
  if (jobDesc && jobDesc.length > JOB_DESC_MAX_LENGTH) {
    return `jobDesc must be at most ${JOB_DESC_MAX_LENGTH} characters.`;
  }
  return null;
};

// Multer reports upload problems through its callback; without this wrapper
// they reach Express's default handler and become a 500 with a stack trace.
const uploadResume = (req, res, next) => {
  upload.single("resume")(req, res, (err) => {
    if (!err) return next();
    if (!(err instanceof multer.MulterError)) return next(err);
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        error: `Resume file is too large. The maximum size is ${config.maxUploadMb} MB.`,
      });
    }
    // Multer stops reading a text field at 1 MB, far above either field's limit.
    if (err.code === "LIMIT_FIELD_VALUE") {
      return res.status(400).json({ error: `${err.field} is too long.` });
    }
    return res.status(400).json({
      error: 'Invalid upload. Send a single PDF in the "resume" field.',
    });
  });
};

const analyzeLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  limit: config.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  // The library adds the Retry-After header to every 429 itself.
  message: {
    error: "Too many analysis requests. Please wait before trying again.",
  },
});

class AnalysisTimeoutError extends Error {}

// Races the Gemini call against a deadline, so a request that never settles
// still gets an answer; the abort signal cancels the underlying HTTP call.
const generateWithTimeout = (request, timeoutMs) => {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AnalysisTimeoutError());
    }, timeoutMs);
  });
  const generation = ai.models.generateContent({
    ...request,
    config: { ...request.config, abortSignal: controller.signal },
  });
  return Promise.race([generation, deadline]).finally(() =>
    clearTimeout(timer)
  );
};

// The limiter runs first so a rejected request never has its upload buffered.
app.post("/api/analyze", analyzeLimiter, uploadResume, async (req, res) => {
  try {
    // Express 5 leaves req.body undefined when the request has no parsed body.
    const { jobTitle, jobDesc } = req.body || {};

    const fieldError = validateJobFields({ jobTitle, jobDesc });
    if (fieldError) {
      return res.status(400).json({ error: fieldError });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: "Resume file missing or not uploaded." });
    }

    console.log("Uploaded resume:", req.file.originalname);

    // The extension and mimetype are client-supplied, so only the content is trusted.
    if (!isPdf(req.file.buffer)) {
      return res.status(400).json({ error: NOT_A_PDF_MESSAGE });
    }

    // ⚡ Bolt: Use memory buffer instead of disk I/O to avoid latency from writing/reading files
    // pdf-parse reads a Buffer through its underlying ArrayBuffer and ignores
    // the byte offset, so a small upload that Node placed in its shared buffer
    // pool is misread. A plain Uint8Array copy has its own ArrayBuffer.
    let parsed;
    try {
      parsed = await pdfParse(new Uint8Array(req.file.buffer));
    } catch (parseError) {
      console.error("PDF parse error:", parseError.message);
      return res.status(400).json({ error: NOT_A_PDF_MESSAGE });
    }
    const resumeText = parsed.text;

    // Scanned and image-only PDFs parse fine but contain no text to analyse.
    if (!resumeText.trim()) {
      return res.status(400).json({
        error:
          "No readable text was found in the PDF. It may be a scanned or image-only document. Please upload a text-based PDF.",
      });
    }

    const prompt = `
You're an expert tech recruiter. Give the following:

1. A 3-bullet executive summary of the resume match
2. A detailed, bullet-pointed resume feedback
3. Suggestions to better match this:

Job Title: "${jobTitle.trim()}"
Job Description: ${jobDesc || "N/A"}
Resume Content:
${resumeText}

Also rate how well the resume matches the job with a score from 0 to 100.

Return the result as a single JSON object and nothing else (no Markdown code fences, no text before or after it), in exactly this shape:
{
  "score": <number from 0 to 100>,
  "summary": [<exactly 3 strings, one per executive summary bullet>],
  "feedback": [<strings, one per detailed feedback bullet>],
  "suggestions": [<strings, one per suggestion>]
}
Each array item is the text of one bullet, without a leading "-" or "*".
`;


    const response = await generateWithTimeout(
      {
        model: config.geminiModel,
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }],
          },
        ],
      },
      config.analyzeTimeoutMs
    );

    res.json(parseAnalysis(response.text));
  } catch (error) {
    if (error instanceof AnalysisTimeoutError) {
      console.error("🔥 Gemini Error: analysis timed out");
      return res
        .status(504)
        .json({ error: "The analysis took too long. Please try again." });
    }
    console.error("🔥 Gemini Error:", error.message);
    res.status(500).json({ error: "AI processing failed." });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/test", async (req, res) => {
  try {
    const response = await ai.models.generateContent({
      model: config.geminiModel,
      contents: [{ role: "user", parts: [{ text: "Say hi!" }] }],
    });

    res.send(response.text);
  } catch (e) {
    console.error("🔥 Gemini Test Error:", e.message);
    res.status(500).send("Test failed: " + e.message);
  }
});

if (require.main === module) {
  if (!config.hasGeminiApiKey) {
    console.error(
      "❌ GEMINI_API_KEY is missing or empty. Set it in hiresense-server/.env (see .env.example) and start the server again."
    );
    process.exit(1);
  }

  app.listen(config.port, () => {
    console.log(`✅ Server running on http://localhost:${config.port}`);
  });
}

module.exports = app;
