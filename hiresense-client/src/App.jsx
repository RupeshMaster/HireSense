import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import axios from "axios";

import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap-icons/font/bootstrap-icons.css";
import "./App.css";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/+$/, "");

const MAX_RESUME_MB = 5;
const MAX_RESUME_BYTES = MAX_RESUME_MB * 1024 * 1024;

const isPdfFile = (file) =>
  file.type === "application/pdf" || /\.pdf$/i.test(file.name);

const formatFileSize = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const pdfFileName = (jobTitle) => {
  const slug = jobTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug ? `hiresense-feedback-${slug}.pdf` : "hiresense-feedback.pdf";
};

const scoreBand = (score) => {
  if (score >= 80) return { label: "Strong match", color: "success" };
  if (score >= 50) return { label: "Good match", color: "warning" };
  return { label: "Needs work", color: "danger" };
};

const THEME_STORAGE_KEY = "hiresense-theme";

// Storage can be unavailable (private browsing, blocked cookies); the theme
// then still works for the current visit.
const readStoredTheme = () => {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    return null;
  }
};

const storeTheme = (theme) => {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Nothing to do: the choice just will not survive a reload.
  }
};

const initialTheme = () => {
  const stored = readStoredTheme();
  if (stored) return stored;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
};

export default function App() {
  const [theme, setTheme] = useState(initialTheme);
  const [jobTitle, setJobTitle] = useState("");
  const [jobDesc, setJobDesc] = useState("");
  const [resume, setResume] = useState(null);
  const [fileError, setFileError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [score, setScore] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const copyTimerRef = useRef(null);
  const [feedbackJobTitle, setFeedbackJobTitle] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const feedbackCardRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Bootstrap switches its colours on this attribute. A layout effect applies
  // it before the first paint, so the page does not flash the other theme.
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-bs-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    storeTheme(next);
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    let problem = "";
    if (file && !isPdfFile(file)) {
      problem = "That file is not a PDF. Please choose a PDF resume.";
    } else if (file && file.size > MAX_RESUME_BYTES) {
      problem = `That file is too large (${formatFileSize(file.size)}). The maximum size is ${MAX_RESUME_MB} MB.`;
    }

    setFileError(problem);
    if (problem) {
      setResume(null);
      // Clears the input so the rejected file's name is not shown as selected.
      e.target.value = "";
      return;
    }
    setResume(file || null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!resume || !jobTitle.trim()) {
      setError("Please upload your resume and enter a job title.");
      return;
    }
    setLoading(true);
    setError("");
    setFeedback("");
    setScore(null);
    setCopied(false);
    setCopyError("");
    setDownloadError("");
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);

    const formData = new FormData();
    formData.append("resume", resume);
    formData.append("jobTitle", jobTitle);
    formData.append("jobDesc", jobDesc);

    try {
      const { data } = await axios.post(`${API_URL}/api/analyze`, formData);
      setFeedback(data.feedback);
      // The server sends null when the model's reply carried no usable score.
      setScore(
        Number.isFinite(data.score)
          ? Math.round(Math.min(100, Math.max(0, data.score)))
          : null
      );
      setFeedbackJobTitle(jobTitle);
    } catch (err) {
      setError(
        err.response?.data?.error || "Something went wrong. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyFeedback = async () => {
    if (!feedback) return;
    setCopyError("");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(feedback);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setCopyError("Failed to copy feedback to clipboard. Please copy it manually.");
    }
  };

  const handleDownloadPdf = async () => {
    if (!feedbackCardRef.current) return;
    setDownloadError("");
    setDownloading(true);
    try {
      // Loaded on demand: html2pdf.js is large and only this button needs it.
      const { default: html2pdf } = await import("html2pdf.js");
      // The PDF is made from a copy, so print-only styles never show on screen.
      const printable = feedbackCardRef.current.cloneNode(true);
      printable.classList.add("pdf-export");
      // A document should print on white, whichever theme is on screen.
      printable.setAttribute("data-bs-theme", "light");
      await html2pdf()
        .set({ margin: 10, filename: pdfFileName(feedbackJobTitle) })
        .from(printable)
        .save();
    } catch {
      setDownloadError("Failed to create the PDF. Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  return (
<div className=" main d-flex align-items-center justify-content-center gradient-bg px-3 py-5">
      <form
        onSubmit={handleSubmit}
        className="glass-card fade-in w-100"
        style={{ maxWidth: "640px" }}
      >
        <div className="text-center mb-4 position-relative">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary position-absolute top-0 end-0"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
          >
            <i className={`bi ${theme === "dark" ? "bi-sun" : "bi-moon-stars"}`} />
          </button>
          <i className="bi bi-stars text-primary display-4 shimmer" />
          <h1 className="text-body-emphasis fw-bold mt-2">HireSense</h1>
          <p className="text-muted lead mb-0">
            🎯 Upload your resume and get AI-powered feedback tailored to your role.
          </p>
        </div>

        <div className="mb-3">
          <label className="form-label fw-semibold">Job Title <span className="text-danger">*</span></label>
          <input
            type="text"
            className="form-control form-control-lg"
            placeholder="e.g. MERN Stack Developer"
            required
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </div>

        <div className="mb-3">
          <label className="form-label fw-semibold">Job Description (Optional)</label>
          <textarea
            className="form-control form-control-lg"
            rows="4"
            placeholder="Paste full job description here..."
            value={jobDesc}
            onChange={(e) => setJobDesc(e.target.value)}
          ></textarea>
        </div>

        <div className="mb-4">
          <label className="form-label fw-semibold">Resume File (PDF only)</label>
          <div className="input-group input-group-lg">
            <span className="input-group-text bg-body-tertiary">
              <i className="bi bi-paperclip"></i>
            </span>
            <input
              type="file"
              className="form-control"
              accept=".pdf"
              onChange={handleFileChange}
            />
          </div>
          {fileError && (
            <div className="small text-danger mt-1" role="alert">
              <i className="bi bi-exclamation-circle me-1"></i> {fileError}
            </div>
          )}
          {resume && (
            <div className="small text-muted mt-1">
              <i className="bi bi-check-circle text-success me-1"></i>{" "}
              {`${resume.name} (${formatFileSize(resume.size)})`}
            </div>
          )}
        </div>

        <button
          type="submit"
          className="btn btn-primary btn-lg w-100 glow-on-hover"
          disabled={loading}
        >
          {loading ? (
            <>
              <span className="spinner-border spinner-border-sm me-2" role="status" />
              Analyzing...
            </>
          ) : (
            "Get AI Suggestions"
          )}
        </button>

        {error && (
          <div className="alert alert-danger mt-3 mb-0" role="alert">
            <i className="bi bi-exclamation-triangle me-2" />
            {error}
          </div>
        )}

        {feedback && score !== null && (
          <div className="mt-5 p-4 score-card">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div>
                <div className="small text-muted fw-semibold">Match score</div>
                <span className="display-4 fw-bold">{score}</span>
                <span className="fs-5 text-muted"> / 100</span>
              </div>
              <span className={`badge fs-6 text-bg-${scoreBand(score).color}`}>
                {scoreBand(score).label}
              </span>
            </div>
            <div
              className="progress mt-3"
              role="progressbar"
              aria-label="Match score"
              aria-valuenow={score}
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <div
                className={`progress-bar bg-${scoreBand(score).color}`}
                style={{ width: `${score}%` }}
              />
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`${
              score !== null ? "mt-3" : "mt-5"
            } p-4 feedback-card react-markdown`}
            ref={feedbackCardRef}
          >
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <h5 className="text-success fw-bold mb-0">
                💡 Smart Resume Feedback
              </h5>
              {/* data-html2canvas-ignore keeps the buttons out of the PDF. */}
              <div className="d-flex gap-2" data-html2canvas-ignore="true">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-success"
                  onClick={handleCopyFeedback}
                  disabled={!feedback}
                >
                  <i className={`bi ${copied ? "bi-check2" : "bi-clipboard"} me-1`} />
                  {copied ? "Copied!" : "Copy feedback"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-success"
                  onClick={handleDownloadPdf}
                  disabled={loading || downloading}
                >
                  <i className="bi bi-download me-1" />
                  {downloading ? "Preparing PDF..." : "Download PDF"}
                </button>
              </div>
            </div>
            {copyError && (
              <div
                className="alert alert-danger py-2 px-3 small mb-3"
                role="alert"
                data-html2canvas-ignore="true"
              >
                {copyError}
              </div>
            )}
            {downloadError && (
              <div
                className="alert alert-danger py-2 px-3 small mb-3"
                role="alert"
                data-html2canvas-ignore="true"
              >
                {downloadError}
              </div>
            )}
            <ReactMarkdown>{feedback}</ReactMarkdown>
          </div>
        )}
      </form>
    </div>
  );
}
