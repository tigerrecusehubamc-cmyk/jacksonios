import { normalizeGameImages, normalizeGameTitle } from "./gameDataNormalizer.js";

// Parses a wallet transaction description.
// Server format: "Game task completed - <game> - <task>" or
// "Game task completed via <provider> - <game> - <task>". Older/plain
// descriptions (e.g. "Daily reward", "Wallet top up") have no " - " parts.
// Returns { title, gameName, taskName }. Never throws.
const DEFAULT_TITLE = "Game Reward";
const GAME_PREFIX = /^game task completed( via .+)?$/i;

export function parseTransactionDescription(description) {
  if (typeof description !== "string" || !description.trim()) {
    return { title: DEFAULT_TITLE, gameName: null, taskName: null };
  }
  const parts = description
    .split(" - ")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { title: DEFAULT_TITLE, gameName: null, taskName: null };
  }
  if (parts.length >= 2 && GAME_PREFIX.test(parts[0])) {
    const [, gameName, ...rest] = parts;
    return { title: gameName, gameName, taskName: rest.join(" - ") || null };
  }
  // Plain description: first part is the title, remainder (if any) is detail.
  return {
    title: parts[0],
    gameName: null,
    taskName: parts.length > 1 ? parts.slice(1).join(" - ") : null,
  };
}

const norm = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");

// games: array of game objects (any provider shape). Returns icon URL or null.
// Icons come from normalizeGameImages, the same helper the game cards use.
export function findGameIcon(gameName, games) {
  const key = norm(gameName);
  if (!key || !Array.isArray(games)) return null;
  const hit = games.find((g) => {
    if (!g || typeof g !== "object") return false;
    let t = "";
    try { t = norm(normalizeGameTitle(g)); } catch { /* ignore */ }
    return norm(g.name) === key || norm(g.title) === key || t === key;
  });
  if (!hit) return null;
  try {
    const img = normalizeGameImages(hit);
    return img?.icon || img?.square_image || null;
  } catch {
    return null;
  }
}
