import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axios from "axios";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import App from "./App.jsx";

vi.mock("axios");

// html2pdf.js draws to a canvas, which jsdom does not implement, so the
// library is replaced by a chainable stub: html2pdf().set().from().save().
const pdfWorker = vi.hoisted(() => ({
  set: vi.fn(),
  from: vi.fn(),
  save: vi.fn(),
}));
vi.mock("html2pdf.js", () => ({ default: () => pdfWorker }));

const resumeFile = () =>
  new File(["%PDF-1.4 fake resume"], "resume.pdf", { type: "application/pdf" });

const titleInput = () => screen.getByPlaceholderText("e.g. MERN Stack Developer");
const descInput = () => screen.getByPlaceholderText("Paste full job description here...");
const fileInput = () => document.querySelector('input[type="file"]');
const submitButton = () =>
  screen.getByRole("button", { name: /get ai suggestions|analyzing/i });

// Lets a test decide when the request to the server settles.
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const fillForm = async (user, { title = "React Developer", desc, file = resumeFile() } = {}) => {
  if (title) await user.type(titleInput(), title);
  if (desc) await user.type(descInput(), desc);
  if (file) await user.upload(fileInput(), file);
};

beforeEach(() => {
  vi.spyOn(window, "alert").mockImplementation(() => {});
  pdfWorker.set.mockReturnValue(pdfWorker);
  pdfWorker.from.mockReturnValue(pdfWorker);
  pdfWorker.save.mockResolvedValue();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("form", () => {
  test("shows the form and no feedback at first", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "HireSense" })).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
    expect(screen.queryByText(/smart resume feedback/i)).not.toBeInTheDocument();
  });

  test("does not submit without a job title", async () => {
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user, { title: "" });

    await user.click(submitButton());

    expect(titleInput()).toBeInvalid();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("does not submit without a resume and says why inline", async () => {
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user, { file: null });

    await user.click(submitButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please upload your resume and enter a job title."
    );
    expect(window.alert).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("does not submit a job title that is only spaces", async () => {
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user, { title: "   " });

    await user.click(submitButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please upload your resume and enter a job title."
    );
    expect(axios.post).not.toHaveBeenCalled();
  });

  test("clears the validation error once the form is submitted correctly", async () => {
    axios.post.mockResolvedValue({ data: { feedback: "ok" } });
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user, { file: null });
    await user.click(submitButton());
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.upload(fileInput(), resumeFile());
    await user.click(submitButton());

    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  test("shows the name and size of the selected resume", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.upload(
      fileInput(),
      new File([new Uint8Array(300 * 1024)], "resume.pdf", { type: "application/pdf" })
    );

    expect(screen.getByText("resume.pdf (300 KB)")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("sends the resume, title and description to the analyze endpoint", async () => {
    axios.post.mockResolvedValue({ data: { feedback: "ok" } });
    const user = userEvent.setup();
    render(<App />);
    const file = resumeFile();
    await fillForm(user, { desc: "Build React apps", file });

    await user.click(submitButton());

    expect(axios.post).toHaveBeenCalledTimes(1);
    const [url, body] = axios.post.mock.calls[0];
    expect(url).toBe("http://localhost:5000/api/analyze");
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("resume")).toBe(file);
    expect(body.get("jobTitle")).toBe("React Developer");
    expect(body.get("jobDesc")).toBe("Build React apps");
  });
});

describe("resume file validation", () => {
  const MB = 1024 * 1024;

  test("rejects a file that is not a PDF", async () => {
    // applyAccept: false lets the test pick a file the accept filter would hide.
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);

    await user.upload(
      fileInput(),
      new File(["hello"], "resume.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      })
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/not a PDF/i);
    expect(screen.queryByText(/resume\.docx/)).not.toBeInTheDocument();
    expect(fileInput().value).toBe("");
  });

  test("rejects a PDF over 5 MB and names the limit", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.upload(
      fileInput(),
      new File([new Uint8Array(6 * MB)], "big.pdf", { type: "application/pdf" })
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That file is too large (6.0 MB). The maximum size is 5 MB."
    );
    expect(screen.queryByText(/big\.pdf/)).not.toBeInTheDocument();
  });

  test("does not submit after a file was rejected", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);
    await user.type(titleInput(), "React Developer");
    await user.upload(fileInput(), new File(["hello"], "notes.txt", { type: "text/plain" }));

    await user.click(submitButton());

    expect(axios.post).not.toHaveBeenCalled();
    expect(
      screen.getByText("Please upload your resume and enter a job title.")
    ).toBeInTheDocument();
  });

  test("accepts a PDF of exactly 5 MB", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.upload(
      fileInput(),
      new File([new Uint8Array(5 * MB)], "resume.pdf", { type: "application/pdf" })
    );

    expect(screen.getByText("resume.pdf (5.0 MB)")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("accepts a .pdf file when the browser reports no MIME type", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);

    await user.upload(fileInput(), new File(["%PDF-1.4"], "resume.PDF", { type: "" }));

    expect(screen.getByText(/resume\.PDF/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("clears the file error once a valid PDF is chosen", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);
    await user.upload(fileInput(), new File(["hello"], "notes.txt", { type: "text/plain" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.upload(fileInput(), resumeFile());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/resume\.pdf/)).toBeInTheDocument();
  });
});

describe("API base URL", () => {
  // The URL is read when App.jsx is first evaluated, so each case loads a
  // fresh copy of the module (and of the Axios mock it imports).
  const submitWithApiUrl = async (value) => {
    vi.stubEnv("VITE_API_URL", value);
    vi.resetModules();
    const { default: FreshApp } = await import("./App.jsx");
    const { default: freshAxios } = await import("axios");
    freshAxios.post.mockResolvedValue({ data: { feedback: "ok" } });
    const user = userEvent.setup();
    render(<FreshApp />);
    await fillForm(user);
    await user.click(submitButton());
    return freshAxios.post.mock.calls[0][0];
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("uses VITE_API_URL when it is set", async () => {
    const url = await submitWithApiUrl("https://api.example.com");

    expect(url).toBe("https://api.example.com/api/analyze");
  });

  test("ignores a trailing slash in VITE_API_URL", async () => {
    const url = await submitWithApiUrl("https://api.example.com/");

    expect(url).toBe("https://api.example.com/api/analyze");
  });

  test("falls back to localhost:5000 when VITE_API_URL is empty", async () => {
    const url = await submitWithApiUrl("");

    expect(url).toBe("http://localhost:5000/api/analyze");
  });
});

describe("analysis", () => {
  test("disables the button while the analysis is running", async () => {
    const request = deferred();
    axios.post.mockReturnValue(request.promise);
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);

    await user.click(submitButton());

    expect(submitButton()).toBeDisabled();
    expect(submitButton()).toHaveTextContent("Analyzing...");

    request.resolve({ data: { feedback: "done" } });

    await waitFor(() => expect(submitButton()).toBeEnabled());
    expect(submitButton()).toHaveTextContent("Get AI Suggestions");
  });

  test("renders the feedback from a successful response as Markdown", async () => {
    axios.post.mockResolvedValue({
      data: { feedback: "## Executive Summary\n\n- Strong React background" },
    });
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);

    await user.click(submitButton());

    expect(await screen.findByText(/smart resume feedback/i)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Executive Summary" })
    ).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Strong React background");
  });

  test("shows the server's error message inline when the request fails", async () => {
    axios.post.mockRejectedValue({
      response: { status: 400, data: { error: "Resume file is too large." } },
    });
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);

    await user.click(submitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Resume file is too large."
    );
    expect(window.alert).not.toHaveBeenCalled();
    expect(submitButton()).toBeEnabled();
    expect(screen.queryByText(/smart resume feedback/i)).not.toBeInTheDocument();
  });

  test("shows a generic message when the failure carries no server message", async () => {
    axios.post.mockRejectedValue(new Error("Network Error"));
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);

    await user.click(submitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Something went wrong. Please try again."
    );
    expect(window.alert).not.toHaveBeenCalled();
  });

  test("hides the previous feedback while a new analysis is running", async () => {
    axios.post.mockResolvedValueOnce({ data: { feedback: "First result" } });
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);
    await user.click(submitButton());
    expect(await screen.findByText("First result")).toBeInTheDocument();

    const second = deferred();
    axios.post.mockReturnValueOnce(second.promise);
    await user.click(submitButton());

    expect(screen.queryByText("First result")).not.toBeInTheDocument();

    second.resolve({ data: { feedback: "Second result" } });

    expect(await screen.findByText("Second result")).toBeInTheDocument();
  });

  test("clears a previous error when a new analysis starts", async () => {
    axios.post.mockRejectedValueOnce(new Error("Network Error"));
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    const second = deferred();
    axios.post.mockReturnValueOnce(second.promise);
    await user.click(submitButton());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    second.resolve({ data: { feedback: "ok" } });
    expect(await screen.findByText("ok")).toBeInTheDocument();
  });
});

describe("copy feedback", () => {
  const showFeedback = async (user) => {
    axios.post.mockResolvedValue({ data: { feedback: "## Feedback\n\n- Point" } });
    render(<App />);
    await fillForm(user);
    await user.click(submitButton());
    return screen.findByRole("button", { name: /copy feedback/i });
  };

  test("copies the raw Markdown and confirms it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const copyButton = await showFeedback(user);

    await user.click(copyButton);

    expect(writeText).toHaveBeenCalledWith("## Feedback\n\n- Point");
    expect(await screen.findByRole("button", { name: /copied!/i })).toBeInTheDocument();
  });

  test("shows an error when the clipboard rejects the copy", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    const copyButton = await showFeedback(user);

    await user.click(copyButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /failed to copy feedback/i
    );
  });
});

describe("download feedback as PDF", () => {
  const showFeedback = async (user, title = "React Developer") => {
    axios.post.mockResolvedValue({ data: { feedback: "## Feedback\n\n- Point" } });
    render(<App />);
    await fillForm(user, { title });
    await user.click(submitButton());
    return screen.findByRole("button", { name: /download pdf/i });
  };

  test("is hidden until there is feedback", () => {
    render(<App />);

    expect(screen.queryByRole("button", { name: /download pdf/i })).not.toBeInTheDocument();
  });

  test("creates a PDF of the feedback card named after the job title", async () => {
    const user = userEvent.setup();
    const downloadButton = await showFeedback(user, "Senior React/Node Developer (Remote)");

    await user.click(downloadButton);

    await waitFor(() => expect(pdfWorker.save).toHaveBeenCalledTimes(1));
    expect(pdfWorker.set).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: "hiresense-feedback-senior-react-node-developer-remote.pdf",
      })
    );
    const source = pdfWorker.from.mock.calls[0][0];
    expect(source).toHaveClass("feedback-card", "pdf-export");
    expect(source).toHaveTextContent("Point");
    expect(document.querySelector(".feedback-card")).not.toHaveClass("pdf-export");
  });

  test("keeps the file name of the analysed job when the title is edited afterwards", async () => {
    const user = userEvent.setup();
    const downloadButton = await showFeedback(user, "React Developer");
    await user.clear(titleInput());
    await user.type(titleInput(), "Something else");

    await user.click(downloadButton);

    await waitFor(() => expect(pdfWorker.save).toHaveBeenCalled());
    expect(pdfWorker.set).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "hiresense-feedback-react-developer.pdf" })
    );
  });

  test("falls back to a plain file name when the title has no Latin letters or digits", async () => {
    const user = userEvent.setup();
    const downloadButton = await showFeedback(user, "开发者");

    await user.click(downloadButton);

    await waitFor(() => expect(pdfWorker.save).toHaveBeenCalled());
    expect(pdfWorker.set).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "hiresense-feedback.pdf" })
    );
  });

  test("is disabled while the PDF is being created", async () => {
    const saving = deferred();
    pdfWorker.save.mockReturnValue(saving.promise);
    const user = userEvent.setup();
    const downloadButton = await showFeedback(user);

    await user.click(downloadButton);

    const busyButton = await screen.findByRole("button", { name: /preparing pdf/i });
    expect(busyButton).toBeDisabled();

    saving.resolve();

    expect(await screen.findByRole("button", { name: /download pdf/i })).toBeEnabled();
  });

  test("shows an error when the PDF cannot be created", async () => {
    pdfWorker.save.mockRejectedValue(new Error("canvas failed"));
    const user = userEvent.setup();
    const downloadButton = await showFeedback(user);

    await user.click(downloadButton);

    expect(await screen.findByRole("alert")).toHaveTextContent(/failed to create the pdf/i);
    expect(screen.getByRole("button", { name: /download pdf/i })).toBeEnabled();
  });

  test("leaves the buttons out of the PDF", async () => {
    const user = userEvent.setup();
    const downloadButton = await showFeedback(user);

    expect(downloadButton.closest("[data-html2canvas-ignore]")).not.toBeNull();
  });
});

describe("match score", () => {
  const analyzeWith = async (data) => {
    axios.post.mockResolvedValueOnce({ data });
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);
    await user.click(submitButton());
    await screen.findByText(/smart resume feedback/i);
    return user;
  };

  test.each([
    [100, "Strong match"],
    [80, "Strong match"],
    [79, "Good match"],
    [50, "Good match"],
    [49, "Needs work"],
    [0, "Needs work"],
  ])("shows a score of %i as a gauge labelled %s", async (score, label) => {
    await analyzeWith({ feedback: "## Feedback", score });

    const gauge = screen.getByRole("progressbar", { name: "Match score" });
    expect(gauge).toHaveAttribute("aria-valuenow", String(score));
    expect(gauge.firstChild).toHaveStyle({ width: `${score}%` });
    expect(screen.getByText(String(score))).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  test("rounds a fractional score", async () => {
    await analyzeWith({ feedback: "## Feedback", score: 72.6 });

    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "73");
    expect(screen.getByText("Good match")).toBeInTheDocument();
  });

  test.each([
    ["null", { feedback: "Plain prose feedback", score: null }],
    ["missing", { feedback: "Plain prose feedback" }],
    ["not a number", { feedback: "Plain prose feedback", score: "82" }],
  ])("shows no gauge when the score is %s", async (label, data) => {
    await analyzeWith(data);

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText("Match score")).not.toBeInTheDocument();
    expect(screen.getByText("Plain prose feedback")).toBeInTheDocument();
  });

  test("removes the previous score when a new analysis starts", async () => {
    const user = await analyzeWith({ feedback: "First", score: 90 });
    expect(screen.getByRole("progressbar")).toBeInTheDocument();

    const second = deferred();
    axios.post.mockReturnValueOnce(second.promise);
    await user.click(submitButton());

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    second.resolve({ data: { feedback: "Second", score: null } });

    expect(await screen.findByText("Second")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});

describe("dark mode", () => {
  const setOsPreference = (prefersDark) => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query) => ({
        matches: prefersDark && query === "(prefers-color-scheme: dark)",
        media: query,
      }))
    );
  };
  const appliedTheme = () => document.documentElement.getAttribute("data-bs-theme");

  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-bs-theme");
    vi.unstubAllGlobals();
  });

  test("starts light when nothing is stored and the OS prefers light", () => {
    setOsPreference(false);

    render(<App />);

    expect(appliedTheme()).toBe("light");
    expect(screen.getByRole("button", { name: "Switch to dark mode" })).toBeInTheDocument();
  });

  test("follows the OS preference on a first visit", () => {
    setOsPreference(true);

    render(<App />);

    expect(appliedTheme()).toBe("dark");
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
    expect(window.localStorage.getItem("hiresense-theme")).toBeNull();
  });

  test("starts light when the browser has no matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);

    render(<App />);

    expect(appliedTheme()).toBe("light");
  });

  test("prefers the stored choice over the OS preference", () => {
    setOsPreference(true);
    window.localStorage.setItem("hiresense-theme", "light");

    render(<App />);

    expect(appliedTheme()).toBe("light");
  });

  test("ignores a stored value that is not a theme", () => {
    setOsPreference(true);
    window.localStorage.setItem("hiresense-theme", "purple");

    render(<App />);

    expect(appliedTheme()).toBe("dark");
  });

  test("switches the theme immediately and remembers the choice", async () => {
    setOsPreference(false);
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(appliedTheme()).toBe("dark");
    expect(window.localStorage.getItem("hiresense-theme")).toBe("dark");

    // A reload: the app mounts again and reads the stored choice.
    unmount();
    document.documentElement.removeAttribute("data-bs-theme");
    render(<App />);

    expect(appliedTheme()).toBe("dark");

    await user.click(screen.getByRole("button", { name: "Switch to light mode" }));

    expect(appliedTheme()).toBe("light");
    expect(window.localStorage.getItem("hiresense-theme")).toBe("light");
  });

  test("still switches when storage is unavailable", async () => {
    setOsPreference(false);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(appliedTheme()).toBe("dark");
  });

  test("exports the PDF in the light theme while the app is dark", async () => {
    setOsPreference(true);
    axios.post.mockResolvedValue({ data: { feedback: "## Feedback\n\n- Point" } });
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);
    await user.click(submitButton());

    await user.click(await screen.findByRole("button", { name: /download pdf/i }));

    await waitFor(() => expect(pdfWorker.from).toHaveBeenCalled());
    expect(pdfWorker.from.mock.calls[0][0]).toHaveAttribute("data-bs-theme", "light");
    expect(appliedTheme()).toBe("dark");
  });

  test("does not submit the form", async () => {
    setOsPreference(false);
    const user = userEvent.setup();
    render(<App />);
    await fillForm(user);

    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));

    expect(axios.post).not.toHaveBeenCalled();
  });
});
