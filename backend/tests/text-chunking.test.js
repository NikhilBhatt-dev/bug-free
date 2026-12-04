const {
  chunkText,
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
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
  });

  it.each([
    ["negative overlap", { chunkSize: 10, overlap: -1 }],
    ["overlap equal to size", { chunkSize: 10, overlap: 10 }],
    ["overlap greater than size", { chunkSize: 10, overlap: 11 }],
    ["zero chunk size", { chunkSize: 0, overlap: 0 }],
    ["fractional chunk size", { chunkSize: 1.5, overlap: 0 }],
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
