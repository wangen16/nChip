const STORAGE_KEY = "nchip_theme_mode";
const MODES = ["system", "light", "dark"];

let themeMode = "system";
let resolvedTheme = "light";
let initialized = false;

function readSystemTheme() {
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
    return info.theme === "dark" ? "dark" : "light";
  } catch (error) {
    return "light";
  }
}

function resolveTheme(mode) {
  return mode === "system" ? readSystemTheme() : mode;
}

function syncNativeChrome() {
  const dark = resolvedTheme === "dark";
  if (wx.setNavigationBarColor) {
    wx.setNavigationBarColor({
      frontColor: "#ffffff",
      backgroundColor: dark ? "#0F2D20" : "#174D32",
      animation: { duration: 180, timingFunc: "easeOut" },
      fail() {}
    });
  }
  if (wx.setBackgroundColor) {
    wx.setBackgroundColor({
      backgroundColor: dark ? "#0D1510" : "#F5F7F3",
      backgroundColorTop: dark ? "#0D1510" : "#F5F7F3",
      backgroundColorBottom: dark ? "#0D1510" : "#F5F7F3",
      fail() {}
    });
  }
}

function updateVisiblePages() {
  if (typeof getCurrentPages !== "function") return;
  getCurrentPages().forEach((page) => {
    if (page && page.setData) {
      page.setData({ theme: resolvedTheme, themeMode });
    }
  });
}

function sync() {
  const nextTheme = resolveTheme(themeMode);
  const changed = nextTheme !== resolvedTheme;
  resolvedTheme = nextTheme;
  if (changed) updateVisiblePages();
  syncNativeChrome();
  return state();
}

function init() {
  if (initialized) return state();
  initialized = true;
  const savedMode = wx.getStorageSync(STORAGE_KEY);
  themeMode = MODES.includes(savedMode) ? savedMode : "system";
  resolvedTheme = resolveTheme(themeMode);
  if (wx.onThemeChange) {
    wx.onThemeChange(() => {
      if (themeMode === "system") sync();
    });
  }
  syncNativeChrome();
  return state();
}

function setMode(mode) {
  if (!MODES.includes(mode)) return state();
  themeMode = mode;
  resolvedTheme = resolveTheme(themeMode);
  wx.setStorageSync(STORAGE_KEY, themeMode);
  updateVisiblePages();
  syncNativeChrome();
  return state();
}

function state() {
  return { theme: resolvedTheme, themeMode };
}

function pageData() {
  if (!initialized) init();
  return state();
}

function applyToPage(page) {
  if (!initialized) init();
  sync();
  page.setData(state());
}

module.exports = { applyToPage, init, pageData, setMode, state, sync };
