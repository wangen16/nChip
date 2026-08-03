const config = require("../config");

const PROFILE_KEY = "nchip_cloud_profile_v1";
const ROOMS_KEY = "nchip_cloud_rooms_v1";

function formatYuan(amountCents) {
  const amount = Math.round(Number(amountCents || 0));
  const sign = amount < 0 ? "-" : "";
  return sign + (Math.abs(amount) / 100).toFixed(2);
}

function firstCharacter(value) {
  return Array.from(String(value || "玩").trim() || "玩")[0];
}

function enhanceProfile(value) {
  const profileValue = value || {};
  return { ...profileValue, avatarText: profileValue.avatarText || firstCharacter(profileValue.nickname) };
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

async function roomSummaries() {
  const rooms = await call("listRooms");
  return cacheRooms(rooms);
}

function recordPayment(roomId, payload) {
  return call("recordPayment", { roomId, ...payload });
}

function collectTable(roomId, payload) {
  return call("collectTable", { roomId, ...payload });
}

function undoRecent(roomId) {
  return call("undoRecent", { roomId });
}

function reverseTransfer(roomId, transferId) {
  return call("reverseTransfer", { roomId, transferId });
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
  bootstrap,
  profile,
  saveProfile,
  cachedRooms,
  roomState,
  transferPage,
  roomSummaries,
  createRoom,
  joinRoom,
  recordPayment,
  collectTable,
  undoRecent,
  reverseTransfer,
  closeRoom,
  markSplashShown,
  uploadFeedbackImage,
  submitFeedback,
  feedbackContext,
  formatYuan,
  firstCharacter
};
