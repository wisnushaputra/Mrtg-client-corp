import * as cheerio from "cheerio";
import type { CactiCsvSample, CactiGraphItem } from "./types";

const CSRF_SCRIPT_TOKEN_RE =
  /(?:var\s+|let\s+|const\s+)?csrfMagicToken\s*=\s*(['"])([^'"\r\n]+)\1/;
const POSITIVE_INT_RE = /^\d+$/;
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const NAIVE_DATETIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/;

function normalizeTitle(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  return raw.replace(/\s+/g, " ").trim();
}

export function extractCsrfToken(html: string): string | null {
  if (!html) {
    return null;
  }

  const $ = cheerio.load(html);
  const inputVal = $('input[name="__csrf_magic"]').first().attr("value")?.trim();
  if (inputVal) {
    return inputVal;
  }

  let scriptToken: string | null = null;
  $("script").each((_, el) => {
    if (scriptToken) {
      return;
    }
    const content = $(el).html() ?? $(el).text();
    const match = CSRF_SCRIPT_TOKEN_RE.exec(content);
    if (match?.[2]?.trim()) {
      scriptToken = match[2].trim();
    }
  });

  if (scriptToken) {
    return scriptToken;
  }

  const fallbackMatch = CSRF_SCRIPT_TOKEN_RE.exec(html);
  return fallbackMatch?.[2]?.trim() || null;
}

export function isCactiLoginPageHtml(html: string): boolean {
  if (!html) {
    return false;
  }

  const $ = cheerio.load(html);
  const hasUserAndPass =
    $('input[name="login_username"]').length > 0 &&
    $('input[name="login_password"]').length > 0;
  if (hasUserAndPass) {
    return true;
  }

  if ($('form[name="login"]').length > 0) {
    return true;
  }

  if ($('input[name="action"][value="login"]').length > 0) {
    return true;
  }

  const title = $("title").text().trim().toLowerCase();
  return (
    title.includes("login to cacti") && $('input[type="password"]').length > 0
  );
}

function parseGraphIdFromUrl(
  rawUrl: string | undefined,
  kind: "view-anchor" | "image"
): number | null {
  if (!rawUrl) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl, "http://cacti.local/");
  } catch {
    return null;
  }

  const pathname = parsed.pathname.toLowerCase();
  if (kind === "view-anchor") {
    if (!pathname.endsWith("/graph.php")) {
      return null;
    }
    if (parsed.searchParams.get("action") !== "view") {
      return null;
    }
  } else if (!pathname.endsWith("/graph_image.php")) {
    return null;
  }

  const idParam = parsed.searchParams.get("local_graph_id")?.trim() ?? "";
  if (!POSITIVE_INT_RE.test(idParam)) {
    return null;
  }

  const id = Number(idParam);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parseAllowedGraphsHtml(html: string): CactiGraphItem[] {
  if (!html) {
    return [];
  }

  const $ = cheerio.load(html);
  const orderedIds: number[] = [];
  const titles = new Map<number, string>();

  const recordCandidate = (id: number, candidateTitle: string): void => {
    if (!titles.has(id)) {
      orderedIds.push(id);
      titles.set(id, candidateTitle);
      return;
    }
    if (!titles.get(id) && candidateTitle) {
      titles.set(id, candidateTitle);
    }
  };

  $("a[href], img[src]").each((_, el) => {
    const $el = $(el);
    const tagName = el.tagName?.toLowerCase();

    if (tagName === "a") {
      const id = parseGraphIdFromUrl($el.attr("href"), "view-anchor");
      if (id === null) {
        return;
      }

      const img = $el.find("img").first();
      const title =
        normalizeTitle($el.text()) ||
        normalizeTitle($el.attr("title")) ||
        normalizeTitle(img.attr("alt")) ||
        normalizeTitle(img.attr("title"));

      recordCandidate(id, title);
      return;
    }

    if (tagName === "img") {
      const id = parseGraphIdFromUrl($el.attr("src"), "image");
      if (id === null) {
        return;
      }

      const parentAnchor = $el.closest("a");
      const title =
        normalizeTitle($el.attr("alt")) ||
        normalizeTitle($el.attr("title")) ||
        normalizeTitle(parentAnchor.attr("title"));

      recordCandidate(id, title);
    }
  });

  return orderedIds.map((cactiGraphId) => ({
    cactiGraphId,
    cactiRawTitle: titles.get(cactiGraphId) || `Graph ${cactiGraphId}`,
  }));
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }

  cells.push(current);
  return cells;
}

function parseCactiTimestamp(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    return null;
  }

  const normalized = NAIVE_DATETIME_RE.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;

  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseBpsCell(raw: string | undefined): number | null {
  if (raw === undefined) {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower === "nan" ||
    lower === "-nan" ||
    lower === "null" ||
    lower === "inf" ||
    lower === "-inf" ||
    lower === "none"
  ) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveTrafficColumnIndices(headers: string[]): {
  inboundIdx: number;
  outboundIdx: number;
} {
  let inboundIdx = -1;
  let outboundIdx = -1;

  for (let i = 1; i < headers.length; i += 1) {
    const header = headers[i].trim().toLowerCase();
    if (
      inboundIdx === -1 &&
      (header.includes("inbound") ||
        header.includes("traffic in") ||
        /\bin\b/.test(header) ||
        header.includes("rx"))
    ) {
      inboundIdx = i;
      continue;
    }
    if (
      outboundIdx === -1 &&
      (header.includes("outbound") ||
        header.includes("traffic out") ||
        /\bout\b/.test(header) ||
        header.includes("tx"))
    ) {
      outboundIdx = i;
    }
  }

  return {
    inboundIdx: inboundIdx !== -1 ? inboundIdx : 1,
    outboundIdx: outboundIdx !== -1 ? outboundIdx : 2,
  };
}

export function parseGraphXportCsv(csv: string): CactiCsvSample[] {
  if (!csv) {
    return [];
  }

  const lines = csv.split(/\r?\n/);
  const samples: CactiCsvSample[] = [];
  let inDataSection = false;
  let inboundIdx = 1;
  let outboundIdx = 2;

  for (const rawLine of lines) {
    if (!rawLine.trim()) {
      continue;
    }

    const cells = parseCsvLine(rawLine);
    const firstCell = cells[0]?.trim() ?? "";

    if (!inDataSection) {
      if (firstCell.toLowerCase() === "date") {
        const indices = resolveTrafficColumnIndices(cells);
        inboundIdx = indices.inboundIdx;
        outboundIdx = indices.outboundIdx;
        inDataSection = true;
        continue;
      }

      if (ISO_DATE_RE.test(firstCell)) {
        inDataSection = true;
      } else {
        continue;
      }
    }

    const timestamp = parseCactiTimestamp(firstCell);
    if (!timestamp) {
      continue;
    }

    samples.push({
      timestamp,
      inboundBps: parseBpsCell(cells[inboundIdx]),
      outboundBps: parseBpsCell(cells[outboundIdx]),
    });
  }

  return samples;
}
