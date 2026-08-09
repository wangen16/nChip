const crypto = require("crypto");

const INACTIVITY_MS = 3 * 60 * 60 * 1000;
const AVATAR_COLORS = ["#2563EB", "#7C3AED", "#DB2777", "#DC2626", "#D97706", "#059669", "#0891B2", "#4F46E5"];

function normalizeNickname(value) {
  return Array.from(String(value || "").trim()).slice(0, 12).join("");
}

function hashId() {
  return crypto.createHash("sha256").update(Array.from(arguments).join("|")).digest("hex");
}

function avatarColorFor(openid) {
  const hex = hashId(openid || "anonymous").slice(0, 8);
  return AVATAR_COLORS[parseInt(hex, 16) % AVATAR_COLORS.length];
}

function beijingDay(timestamp) {
  const value = typeof timestamp === "number" ? timestamp : Date.now();
  return new Date(value + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isInactive(room, timestamp) {
  if (!room || room.status !== "active") return false;
  const baseline = new Date(room.lastScoreAt || room.createdAt).getTime();
  const current = typeof timestamp === "number" ? timestamp : Date.now();
  return Number.isFinite(baseline) && current - baseline >= INACTIVITY_MS;
}

function firstCharacter(nickname) {
  return Array.from(normalizeNickname(nickname) || "玩")[0];
}

function avatarText(nickname) {
  return Array.from(normalizeNickname(nickname) || "玩家").slice(0, 2).join("");
}

module.exports = {
  INACTIVITY_MS,
  AVATAR_COLORS,
  normalizeNickname,
  hashId,
  avatarColorFor,
  beijingDay,
  isInactive,
  firstCharacter,
  avatarText
};
