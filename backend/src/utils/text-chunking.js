const DEFAULT_MAX_CHUNK_SIZE = 1000;
const DEFAULT_CHUNK_SIZE = DEFAULT_MAX_CHUNK_SIZE;
const DEFAULT_CHUNK_OVERLAP = 200;

const SECTION_HEADINGS = {
  summary: ["summary", "professional summary", "profile", "objective"],
  skills: ["skills", "technical skills", "core competencies", "technologies"],
  experience: [
    "experience",
    "work experience",
    "professional experience",
    "employment history",
  ],
  projects: ["projects", "personal projects", "selected projects"],
  education: ["education", "academic background"],
  certifications: ["certifications", "certificates", "licenses"],
  other: ["publications", "awards", "languages", "volunteer experience"],
};

const SORTED_SECTION_ALIASES = Object.entries(SECTION_HEADINGS)
  .flatMap(([type, aliases]) => aliases.map((alias) => ({ type, alias })))
  .sort((left, right) => right.alias.length - left.alias.length);

function normalizeLine(line) {
  return line.replace(/\s+/g, " ").trim();
}

function matchSectionHeading(line) {
  const candidate = line
    .replace(/^#{1,6}\s*/, "")
    .replace(/^\d+[.)]\s*/, "")
    .trim();
  const lowerCandidate = candidate.toLowerCase();

  for (const { type, alias } of SORTED_SECTION_ALIASES) {
    if (lowerCandidate === alias) {
      return { type, heading: candidate, remainder: "" };
    }

    if (!lowerCandidate.startsWith(alias)) continue;
    const separator = candidate[alias.length];
    if (!separator || !/[:\-–—]/u.test(separator)) continue;

    return {
      type,
      heading: candidate.slice(0, alias.length).trim(),
      remainder: candidate
        .slice(alias.length + 1)
        .replace(/^[\s:—–-]+/u, "")
        .trim(),
    };
  }

  return null;
}

function parseSections(text) {
  const sections = [{ type: null, heading: "", lines: [] }];

  for (const rawLine of text.split(/\r\n?|\n/u)) {
    const line = normalizeLine(rawLine);
    if (!line) continue;

    const sectionHeading = matchSectionHeading(line);
    if (sectionHeading) {
      sections.push({
        type: sectionHeading.type,
        heading: sectionHeading.heading,
        lines: sectionHeading.remainder ? [sectionHeading.remainder] : [],
      });
    } else {
      sections[sections.length - 1].lines.push(line);
    }
  }

  return sections.filter((section) => section.lines.length > 0);
}

function isProjectTitle(line, nextLine) {
  const candidate = line.replace(/^[-*•]\s*/u, "").trim();
  if (/^project\b(?:\s*#?\d+)?\s*[:—–-]/iu.test(candidate)) {
    return true;
  }
  const numberedTitle = candidate.match(/^\d+[.)]\s+(.+)$/u)?.[1];
  const title = numberedTitle || candidate;
  if (!nextLine || title.length > 100 || /[.!?]$/u.test(title)) {
    return false;
  }
  if (
    /^(?:build|built|create|created|develop|developed|design|designed|implement|implemented|engineer|engineered|led|work|worked|use|used|integrate|integrated|deliver|delivered|responsible)\b/iu.test(
      title,
    )
  ) {
    return false;
  }

  const words = title.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || [];
  if (words.length < 2) return false;
  const titleCaseWords = words.filter((word) => {
    const firstCharacter = Array.from(word)[0];
    return firstCharacter === firstCharacter.toUpperCase();
  }).length;
  const titleCaseRatio = titleCaseWords / words.length;
  const projectNoun =
    /\b(?:app|application|platform|system|editor|dashboard|generator|cli|tool|website|portal|service|tracker|e-commerce|real-time|collaborative)\b/iu.test(
      title,
    );

  return (
    (numberedTitle && (titleCaseRatio >= 0.3 || projectNoun)) ||
    titleCaseRatio >= 0.6 ||
    (projectNoun && titleCaseRatio >= 0.3)
  );
}

function splitProjectEntries(lines) {
  const entries = [];
  let preamble = [];
  let currentEntry = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (isProjectTitle(line, lines[index + 1])) {
      if (currentEntry) entries.push(currentEntry);
      else if (preamble.length) {
        entries.push({ title: "", lines: preamble });
        preamble = [];
      }
      currentEntry = { title: line, lines: [] };
    } else if (currentEntry) {
      currentEntry.lines.push(line);
    } else {
      preamble.push(line);
    }
  }

  if (currentEntry) entries.push(currentEntry);
  else if (preamble.length) entries.push({ title: "", lines: preamble });
  return entries;
}

function splitText(text, maxChunkSize, overlap) {
  const characters = Array.from(text);
  if (!characters.length) return [];

  const step = maxChunkSize - overlap;
  const chunks = [];
  for (let start = 0; start < characters.length; start += step) {
    chunks.push(
      characters
        .slice(start, start + maxChunkSize)
        .join("")
        .trim(),
    );
    if (start + maxChunkSize >= characters.length) break;
  }
  return chunks.filter(Boolean);
}

function chunkWithHeading(heading, text, maxChunkSize, overlap) {
  const prefix = heading ? `${heading}\n` : "";
  const prefixLength = Array.from(prefix).length;
  const availableSize = maxChunkSize - prefixLength;

  if (prefixLength && availableSize < 1) {
    return splitText(
      `${heading}${text ? `\n${text}` : ""}`,
      maxChunkSize,
      overlap,
    );
  }
  if (!text) return prefix ? [heading] : [];

  if (!prefix) return splitText(text, maxChunkSize, overlap);
  const localOverlap = Math.min(overlap, Math.max(availableSize - 1, 0));
  return splitText(text, availableSize, localOverlap).map(
    (chunk) => `${prefix}${chunk}`,
  );
}

function chunkSection(section, maxChunkSize, overlap) {
  if (!section.lines.length) return [];
  if (section.type !== "projects") {
    return chunkWithHeading(
      section.heading,
      section.lines.join(" "),
      maxChunkSize,
      overlap,
    );
  }

  const entries = splitProjectEntries(section.lines);
  if (!entries.some((entry) => entry.title)) {
    return chunkWithHeading(
      section.heading,
      section.lines.join(" "),
      maxChunkSize,
      overlap,
    );
  }

  return entries.flatMap((entry) => {
    const heading = [section.heading, entry.title].filter(Boolean).join("\n");
    return chunkWithHeading(
      heading,
      entry.lines.join(" "),
      maxChunkSize,
      overlap,
    );
  });
}

function chunkText(text, options = {}) {
  if (typeof text !== "string") {
    throw new TypeError("Text to chunk must be a string");
  }
  if (
    options === null ||
    typeof options !== "object" ||
    Array.isArray(options)
  ) {
    throw new TypeError("Chunking options must be an object");
  }

  const chunkSize =
    options.maxChunkSize === undefined
      ? options.chunkSize === undefined
        ? DEFAULT_MAX_CHUNK_SIZE
        : options.chunkSize
      : options.maxChunkSize;
  const { overlap = DEFAULT_CHUNK_OVERLAP } = options;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError("maxChunkSize must be a positive safe integer");
  }
  if (!Number.isSafeInteger(overlap) || overlap < 0) {
    throw new RangeError("overlap must be a non-negative safe integer");
  }
  if (overlap >= chunkSize) {
    throw new RangeError("overlap must be smaller than maxChunkSize");
  }

  const normalizedText = text.trim();
  if (!normalizedText) return [];

  return parseSections(normalizedText).flatMap((section) =>
    chunkSection(section, chunkSize, overlap),
  );
}

module.exports = {
  chunkText,
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
  DEFAULT_MAX_CHUNK_SIZE,
};
