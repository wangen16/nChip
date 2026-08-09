const config = require("../config");

const CACHE_SCOPE = String(config.cloudEnvId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
const PROFILE_KEY = "nchip_cloud_profile_" + CACHE_SCOPE + "_v1";
const ROOMS_KEY = "nchip_cloud_rooms_" + CACHE_SCOPE + "_v1";
const PENDING_RECORD_KEY = "nchip_pending_record_" + CACHE_SCOPE + "_v1";
const PENDING_RECORD_TTL_MS = 24 * 60 * 60 * 1000;
const LEDGER_RETRY_DELAYS_MS = [0, 400, 1200, 3000];

function formatYuan(amountCents) {
  const amount = Math.round(Number(amountCents || 0));
  const sign = amount < 0 ? "-" : "";
  return sign + (Math.abs(amount) / 100).toFixed(2);
}

function firstCharacter(value) {
  return Array.from(String(value || "玩").trim() || "玩")[0];
}

function avatarText(value) {
  return Array.from(String(value || "玩家").trim() || "玩家").slice(0, 2).join("");
}

const AVATAR_ACCENTS = ["#F6C453", "#7DD3FC", "#C4B5FD", "#FDA4AF", "#86EFAC", "#FDBA74", "#67E8F9", "#F0ABFC"];

function avatarBackground(identity, baseColor) {
  const source = String(identity || "player");
  let hash = 0;
  Array.from(source).forEach((character) => { hash = ((hash * 31) + character.codePointAt(0)) >>> 0; });
  const accent = AVATAR_ACCENTS[hash % AVATAR_ACCENTS.length];
  return "linear-gradient(135deg, " + (baseColor || "#2563EB") + " 0%, " + (baseColor || "#2563EB") + " 68%, " + accent + " 68%, " + accent + " 100%)";
}

function enhanceProfile(value) {
  const profileValue = value || {};
  return { ...profileValue, avatarText: avatarText(profileValue.nickname) };
}

async function call(type, data) {
  if (!wx.cloud) throw new Error("当前微信版本不支持云开发，请升级微信后重试");
  try {
    const response = await wx.cloud.callFunction({
      name: config.cloudFunctionName,
      data: { type, data: data || {} }
    });
    const result = response.result || {};
    if (!result.success) {
      const error = new Error(result.message || "服务暂时不可用，请稍后重试");
      error.code = result.errorCode || "CLOUD_ERROR";
      throw error;
    }
    return result.data;
  } catch (error) {
    if (error && error.code) throw error;
    const wrapped = new Error((error && error.errMsg) || (error && error.message) || "网络连接失败，请稍后重试");
    wrapped.code = "NETWORK_ERROR";
    throw wrapped;
  }
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isRetryableLedgerError(error) {
  return error && ["INTERNAL_ERROR", "NETWORK_ERROR"].includes(error.code);
}

async function callLedger(type, data) {
  let lastError;
  for (let attempt = 0; attempt < LEDGER_RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt) await wait(LEDGER_RETRY_DELAYS_MS[attempt]);
    try {
      return await call(type, data);
    } catch (error) {
      if (!isRetryableLedgerError(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

function pendingRecord(roomId) {
  const value = wx.getStorageSync(PENDING_RECORD_KEY) || null;
  if (!value || value.roomId !== roomId) return null;
  if (!Number(value.createdAt) || Date.now() - Number(value.createdAt) > PENDING_RECORD_TTL_MS) {
    wx.removeStorageSync(PENDING_RECORD_KEY);
    return null;
  }
  return value;
}

function savePendingRecord(value) {
  wx.setStorageSync(PENDING_RECORD_KEY, value);
  return value;
}

function clearPendingRecord(requestId) {
  const value = wx.getStorageSync(PENDING_RECORD_KEY) || null;
  if (!value || !requestId || value.requestId === requestId) wx.removeStorageSync(PENDING_RECORD_KEY);
}

function profile() {
  return enhanceProfile(wx.getStorageSync(PROFILE_KEY) || {});
}

function cacheProfile(value) {
  const enhanced = enhanceProfile(value);
  wx.setStorageSync(PROFILE_KEY, enhanced);
  return enhanced;
}

function cachedRooms() {
  return wx.getStorageSync(ROOMS_KEY) || [];
}

function cacheRooms(value) {
  wx.setStorageSync(ROOMS_KEY, value || []);
  return value || [];
}

async function bootstrap() {
  const data = await call("bootstrap");
  data.user = cacheProfile(data.user);
  cacheRooms(data.rooms);
  return data;
}

function isTemporaryAvatar(path) {
  return path && !/^cloud:\/\//.test(path);
}

function cloudStoragePath(directory, fileName) {
  return [config.cloudStorageRoot, directory, fileName].join("/");
}

async function uploadAvatar(path) {
  if (!isTemporaryAvatar(path)) return path || "";
  const extensionMatch = String(path).match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
  const extension = extensionMatch ? extensionMatch[1].toLowerCase() : "jpg";
  const fileName = Date.now() + "_" + Math.floor(Math.random() * 1000000) + "." + extension;
  const cloudPath = cloudStoragePath("avatars", fileName);
  const uploaded = await wx.cloud.uploadFile({ cloudPath, filePath: path });
  return uploaded.fileID;
}

async function saveProfile(payload) {
  const current = profile();
  const avatarUrl = await uploadAvatar(payload.avatarUrl || current.avatarUrl || "");
  const value = await call("saveProfile", { nickname: payload.nickname, avatarUrl });
  return cacheProfile(value);
}

async function createRoom(payload) {
  return call("createRoom", { name: payload.name });
}

async function joinRoom(roomCode) {
  return call("joinRoom", { roomCode });
}

async function roomState(roomId, options) {
  return call("getRoom", { roomId, ...(options || {}) });
}

async function transferPage(roomId, options) {
  return call("listTransfers", { roomId, ...(options || {}) });
}

async function roomQrCode(roomId) {
  let envVersion = "release";
  try {
    envVersion = wx.getAccountInfoSync().miniProgram.envVersion || envVersion;
  } catch (error) {
    envVersion = "release";
  }
  async function load(force) {
    const result = await call("getRoomQrCode", { roomId, force, envVersion });
    const urls = await wx.cloud.getTempFileURL({ fileList: [result.fileId] });
    const file = urls.fileList && urls.fileList[0];
    return file && file.status === 0 && file.tempFileURL ? { ...result, url: file.tempFileURL } : null;
  }
  const cached = await load(false);
  if (cached) return cached;
  const regenerated = await load(true);
  if (!regenerated) throw new Error("房间二维码暂时无法加载");
  return regenerated;
}

async function roomSummaries() {
  const rooms = await call("listRooms");
  return cacheRooms(rooms);
}

function recordPayment(roomId, payload) {
  return callLedger("recordPayment", { roomId, ...payload });
}

function collectTable(roomId, payload) {
  return callLedger("collectTable", { roomId, ...payload });
}

function undoRecent(roomId) {
  return call("undoRecent", { roomId });
}

function reverseTransfer(roomId, transferId) {
  return callLedger("reverseTransfer", { roomId, transferId });
}

function closeRoom(roomId) {
  return call("closeRoom", { roomId });
}

function markSplashShown(day) {
  return call("markSplashShown", { day });
}

function feedbackContext(context) {
  let account = {};
  let device = {};
  let appBase = {};
  try {
    account = wx.getAccountInfoSync ? wx.getAccountInfoSync() : {};
  } catch (error) {
    account = {};
  }
  try {
    device = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync();
  } catch (error) {
    device = {};
  }
  try {
    appBase = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
  } catch (error) {
    appBase = {};
  }
  const miniProgram = account.miniProgram || {};
  return {
    sourcePage: String(context.sourcePage || ""),
    roomId: String(context.roomId || ""),
    errorCode: String(context.errorCode || ""),
    errorMessage: String(context.errorMessage || ""),
    appVersion: String(miniProgram.version || ""),
    envVersion: String(miniProgram.envVersion || ""),
    sdkVersion: String(appBase.SDKVersion || ""),
    platform: String(device.platform || ""),
    system: String(device.system || ""),
    model: String(device.model || "")
  };
}

async function uploadFeedbackImage(filePath, requestId, index) {
  const extensionMatch = String(filePath || "").match(/\.([a-zA-Z0-9]+)(?:\?|$)/);
  const extension = extensionMatch ? extensionMatch[1].toLowerCase() : "jpg";
  const safeExtension = /^(jpg|jpeg|png|webp|gif)$/.test(extension) ? extension : "jpg";
  const fileName = requestId + "/" + index + "_" + Date.now() + "." + safeExtension;
  const cloudPath = cloudStoragePath("feedback", fileName);
  const uploaded = await wx.cloud.uploadFile({ cloudPath, filePath });
  return uploaded.fileID;
}

function submitFeedback(payload) {
  return call("submitFeedback", {
    requestId: payload.requestId,
    category: payload.category,
    content: payload.content,
    imageFileIds: payload.imageFileIds || [],
    context: feedbackContext(payload.context || {})
  });
}

module.exports = {
  call,
  callLedger,
  bootstrap,
  profile,
  saveProfile,
  cachedRooms,
  roomState,
  roomQrCode,
  transferPage,
  roomSummaries,
  createRoom,
  joinRoom,
  recordPayment,
  collectTable,
  pendingRecord,
  savePendingRecord,
  clearPendingRecord,
  undoRecent,
  reverseTransfer,
  closeRoom,
  markSplashShown,
  uploadFeedbackImage,
  submitFeedback,
  feedbackContext,
  formatYuan,
  firstCharacter,
  avatarText,
  avatarBackground
};
