const {
  chunkText,
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_MAX_CHUNK_SIZE,
} = require("../src/utils/text-chunking");

describe("text chunking utility", () => {
  it("returns short text as one normalized chunk", () => {
    expect(chunkText("A short CV text")).toEqual(["A short CV text"]);
  });

  it("splits long text without changing its order or dropping characters", () => {
    const text = "abcdefghijklmnopqrstuvwxyz";
    const chunks = chunkText(text, { chunkSize: 10, overlap: 2 });
    const withoutOverlap = chunks
      .map((chunk, index) => (index === 0 ? chunk : chunk.slice(2)))
      .join("");

    expect(chunks).toEqual(["abcdefghij", "ijklmnopqr", "qrstuvwxyz"]);
    expect(withoutOverlap).toBe(text);
  });

  it("uses the configured overlap between adjacent chunks", () => {
    const chunks = chunkText("0123456789abcdefgh", {
      chunkSize: 10,
      overlap: 3,
    });

    expect(chunks[0].slice(-3)).toBe(chunks[1].slice(0, 3));
    expect(chunks[1].slice(-3)).toBe(chunks[2].slice(0, 3));
  });

  it("normalizes whitespace without creating empty chunks", () => {
    expect(chunkText(" \n alpha\t  beta\r\n gamma \t")).toEqual([
      "alpha beta gamma",
    ]);
  });

  it("returns no chunks for empty or whitespace-only text", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText(" \n\t ")).toEqual([]);
  });

  it("applies safe default size and overlap", () => {
    const text = "x".repeat(DEFAULT_CHUNK_SIZE * 2);
    const chunks = chunkText(text);

    expect(chunks[0]).toHaveLength(DEFAULT_CHUNK_SIZE);
    expect(chunks[1]).toHaveLength(DEFAULT_CHUNK_SIZE);
    expect(chunks[0].slice(-DEFAULT_CHUNK_OVERLAP)).toBe(
      chunks[1].slice(0, DEFAULT_CHUNK_OVERLAP),
    );
    expect(DEFAULT_MAX_CHUNK_SIZE).toBe(DEFAULT_CHUNK_SIZE);
  });

  it("keeps explicitly headed projects in separate chunks", () => {
    const chunks = chunkText(
      [
        "Projects",
        "Project: Real-Time Collaborative Code Editor",
        "Built with Socket.IO and Yjs for shared editing.",
        "1. Added live cursor presence for collaborators.",
        "Project: E-commerce Platform",
        "Implemented checkout using JWT and Stripe.",
      ].join("\n"),
    );

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toContain(
      "Projects\nProject: Real-Time Collaborative Code Editor",
    );
    expect(chunks[0]).toContain("Socket.IO and Yjs");
    expect(chunks[0]).toContain("live cursor presence");
    expect(chunks[0]).not.toContain("Stripe");
    expect(chunks[1]).toContain("Projects\nProject: E-commerce Platform");
    expect(chunks[1]).toContain("JWT and Stripe");
    expect(chunks[1]).not.toContain("Socket.IO");
  });

  it("recognizes likely project-title lines without explicit project labels", () => {
    const chunks = chunkText(
      [
        "Projects",
        "Real-Time Collaborative Code Editor",
        "Built with Socket.IO and Yjs.",
        "E-commerce Platform",
        "Implemented checkout using JWT and Stripe.",
      ].join("\n"),
    );

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toContain("Socket.IO and Yjs");
    expect(chunks[0]).not.toContain("Stripe");
    expect(chunks[1]).toContain("JWT and Stripe");
    expect(chunks[1]).not.toContain("Socket.IO");
  });

  it("preserves skills, experience, and education section boundaries", () => {
    const chunks = chunkText(
      [
        "Skills: JavaScript, React, Node.js",
        "Experience",
        "Built customer-facing services at Example Inc.",
        "Education",
        "BSc in Computer Science, Example University.",
      ].join("\n"),
    );

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toContain("Skills");
    expect(chunks[0]).toContain("JavaScript, React, Node.js");
    expect(chunks[0]).not.toContain("Example Inc.");
    expect(chunks[1]).toContain("Experience");
    expect(chunks[1]).toContain("Example Inc.");
    expect(chunks[1]).not.toContain("Example University");
    expect(chunks[2]).toContain("Education");
    expect(chunks[2]).toContain("Example University");
  });

  it("handles plain-text CVs without recognized headings", () => {
    const text =
      "Built dependable APIs for customer accounts.\nWorked with a small engineering team.";
    expect(chunkText(text)).toEqual([
      "Built dependable APIs for customer accounts. Worked with a small engineering team.",
    ]);
  });

  it("keeps long project descriptions within the configured maximum", () => {
    const description = "Implemented a reliable feature for users. ".repeat(12);
    const chunks = chunkText(
      [
        "Projects",
        "Project: Long Project",
        description,
        "Project: Separate Project",
        "Created an independent reporting tool.",
      ].join("\n"),
      { maxChunkSize: 64, overlap: 8 },
    );
    const longProjectChunks = chunks.filter((chunk) =>
      chunk.includes("Project: Long Project"),
    );

    expect(longProjectChunks.length).toBeGreaterThan(1);
    expect(chunks.some((chunk) => chunk.includes("Separate Project"))).toBe(
      true,
    );
    for (const chunk of chunks) {
      expect(Array.from(chunk).length).toBeLessThanOrEqual(64);
    }
    expect(
      longProjectChunks.every((chunk) => !chunk.includes("Separate Project")),
    ).toBe(true);
  });

  it("splits long non-project sections without losing their text", () => {
    const markers = Array.from({ length: 10 }, (_, index) => `marker${index}`);
    const experience = markers
      .map((marker) => `${marker}-delivered-reliable-service`)
      .join(" ");
    const chunks = chunkText(`Experience\n${experience}`, {
      maxChunkSize: 64,
      overlap: 8,
    });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk).toContain("Experience\n");
      expect(Array.from(chunk).length).toBeLessThanOrEqual(64);
    }
    for (const marker of markers) {
      expect(chunks.some((chunk) => chunk.includes(marker))).toBe(true);
    }
  });

  it("preserves Unicode characters and normalizes whitespace", () => {
    const chunks = chunkText("Skills\n  日本語\tand 😀 experience  ");

    expect(chunks).toEqual(["Skills\n日本語 and 😀 experience"]);
    expect(chunkText("ab😀cd", { maxChunkSize: 2, overlap: 0 })).toEqual([
      "ab",
      "😀c",
      "d",
    ]);
  });

  it("returns no chunks for headings without readable content", () => {
    expect(chunkText("Skills\nEducation\nProjects")).toEqual([]);
    expect(chunkText(" \n\t ")).toEqual([]);
  });

  it("accepts maxChunkSize while retaining the legacy chunkSize option", () => {
    const text = "x".repeat(25);

    expect(
      chunkText(text, { maxChunkSize: 10, overlap: 0 }).map(
        (chunk) => Array.from(chunk).length,
      ),
    ).toEqual([10, 10, 5]);
    expect(
      chunkText(text, { chunkSize: 10, overlap: 0 }).map(
        (chunk) => Array.from(chunk).length,
      ),
    ).toEqual([10, 10, 5]);
  });

  it.each([
    ["negative overlap", { chunkSize: 10, overlap: -1 }],
    ["overlap equal to size", { chunkSize: 10, overlap: 10 }],
    ["overlap greater than size", { chunkSize: 10, overlap: 11 }],
    ["zero chunk size", { chunkSize: 0, overlap: 0 }],
    ["fractional chunk size", { chunkSize: 1.5, overlap: 0 }],
    ["invalid maximum chunk size", { maxChunkSize: 0, overlap: 0 }],
  ])("rejects invalid configuration: %s", (description, options) => {
    expect(() => chunkText("text", options)).toThrow(RangeError);
  });

  it("rejects non-string input and non-object options", () => {
    expect(() => chunkText(null)).toThrow(TypeError);
    expect(() => chunkText("text", null)).toThrow(TypeError);
    expect(() => chunkText("text", [])).toThrow(TypeError);
  });

  it("does not split Unicode surrogate pairs between chunks", () => {
    expect(chunkText("ab😀cd", { chunkSize: 2, overlap: 0 })).toEqual([
      "ab",
      "😀c",
      "d",
    ]);
  });
});
