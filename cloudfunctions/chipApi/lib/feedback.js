const CATEGORIES = ["bug", "confusing", "suggestion", "other"];
const MAX_IMAGES = 3;
const policy = require("./policy");
const { STORAGE_PATHS } = require("./resources");

function businessError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function text(value, maxLength) {
  return Array.from(String(value == null ? "" : value).trim()).slice(0, maxLength).join("");
}

function normalizeContext(value) {
  const context = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    sourcePage: text(context.sourcePage, 80),
    roomId: text(context.roomId, 40),
    errorCode: text(context.errorCode, 80),
    errorMessage: text(context.errorMessage, 300),
    appVersion: text(context.appVersion, 40),
    envVersion: text(context.envVersion, 20),
    sdkVersion: text(context.sdkVersion, 30),
    platform: text(context.platform, 30),
    system: text(context.system, 80),
    model: text(context.model, 80)
  };
}

function normalizeFeedback(data) {
  const input = data && typeof data === "object" ? data : {};
  const requestId = text(input.requestId, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) {
    throw businessError("INVALID_FEEDBACK_REQUEST", "反馈请求编号无效，请重试");
  }

  const category = text(input.category, 30);
  if (!CATEGORIES.includes(category)) {
    throw businessError("INVALID_FEEDBACK_CATEGORY", "请选择问题类型");
  }

  const content = text(input.content, 501);
  const contentLength = Array.from(content).length;
  if (contentLength < 10) throw businessError("FEEDBACK_TOO_SHORT", "请至少输入 10 个字");
  if (contentLength > 500) throw businessError("FEEDBACK_TOO_LONG", "问题描述不能超过 500 个字");

  if (!Array.isArray(input.imageFileIds) || input.imageFileIds.length > MAX_IMAGES) {
    throw businessError("INVALID_FEEDBACK_IMAGES", "最多上传 3 张截图");
  }
  const imageFileIds = input.imageFileIds.map((item) => text(item, 500));
  const feedbackPath = STORAGE_PATHS.feedback.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const feedbackFilePattern = new RegExp(`^cloud://[^/]+/${feedbackPath}/[A-Za-z0-9_./-]+$`);
  if (imageFileIds.some((item) => !feedbackFilePattern.test(item))) {
    throw businessError("INVALID_FEEDBACK_IMAGE", "截图文件无效，请重新选择");
  }

  return {
    requestId,
    category,
    content,
    imageFileIds,
    context: normalizeContext(input.context)
  };
}

function feedbackId(openid, requestId) {
  return policy.hashId("feedback", openid, requestId);
}

module.exports = {
  CATEGORIES,
  MAX_IMAGES,
  feedbackId,
  normalizeContext,
  normalizeFeedback
};
