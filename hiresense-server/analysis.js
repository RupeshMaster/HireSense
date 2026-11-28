const SECTION_TITLES = {
  summary: "Executive Summary",
  feedback: "Detailed Feedback",
  suggestions: "Suggestions",
};
const SECTION_NAMES = Object.keys(SECTION_TITLES);

const emptySections = () => ({ summary: [], feedback: [], suggestions: [] });

const isScore = (value) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;

const isBulletList = (value) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((item) => typeof item === "string" && item.trim() !== "");

// Models often wrap JSON in a Markdown code fence or add a sentence around it
// even when asked not to, so only the outermost {...} is parsed.
const extractJsonObject = (text) => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
};

const toMarkdown = (sections) =>
  SECTION_NAMES.filter((name) => sections[name].length > 0)
    .map((name) =>
      [
        `## ${SECTION_TITLES[name]}`,
        "",
        ...sections[name].map((bullet) => `- ${bullet}`),
      ].join("\n")
    )
    .join("\n\n");

// Turns the model's reply into the API response. `feedback` always holds
// Markdown; `score` and `sections` are only filled when the reply is the JSON
// object the prompt asks for and every part of it is valid.
const parseAnalysis = (replyText) => {
  const text = typeof replyText === "string" ? replyText : "";
  const data = extractJsonObject(text);
  if (!data) {
    return { feedback: text, score: null, sections: emptySections() };
  }

  const sections = emptySections();
  SECTION_NAMES.forEach((name) => {
    if (isBulletList(data[name])) {
      sections[name] = data[name].map((bullet) => bullet.trim());
    }
  });
  const complete =
    isScore(data.score) &&
    SECTION_NAMES.every((name) => sections[name].length > 0);

  if (complete) {
    return { feedback: toMarkdown(sections), score: data.score, sections };
  }

  // Incomplete JSON: show the bullet lists that are usable rather than raw JSON.
  return {
    feedback: toMarkdown(sections) || text,
    score: null,
    sections: emptySections(),
  };
};

module.exports = { parseAnalysis };
