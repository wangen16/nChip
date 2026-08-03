const store = require("../../utils/store");
const theme = require("../../utils/theme");

const CATEGORIES = [
  { value: "bug", label: "功能异常" },
  { value: "confusing", label: "操作不清楚" },
  { value: "suggestion", label: "体验建议" },
  { value: "other", label: "其他" }
];

function decode(value) {
  try {
    return decodeURIComponent(String(value || ""));
  } catch (error) {
    return String(value || "");
  }
}

function createRequestId() {
  return "feedback_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
}

Page({
  data: {
    categories: CATEGORIES,
    category: "bug",
    content: "",
    contentLength: 0,
    contentError: "",
    images: [],
    requestId: "",
    context: {},
    submitting: false,
    ...theme.pageData()
  },
  onLoad(query) {
    this.setData({
      requestId: createRequestId(),
      context: {
        sourcePage: decode(query.sourcePage),
        roomId: decode(query.roomId),
        errorCode: decode(query.errorCode),
        errorMessage: decode(query.errorMessage)
      }
    });
  },
  onShow() {
    theme.applyToPage(this);
  },
  onUnload() {
    if (this.successTimer) clearTimeout(this.successTimer);
  },
  chooseCategory(event) {
    if (this.data.submitting) return;
    this.setData({ category: event.currentTarget.dataset.value });
  },
  inputContent(event) {
    const content = event.detail.value;
    this.setData({
      content,
      contentLength: Array.from(content).length,
      contentError: ""
    });
  },
  validateContent() {
    const length = Array.from(String(this.data.content || "").trim()).length;
    let contentError = "";
    if (length < 10) contentError = "请至少输入 10 个字，方便我们定位问题。";
    if (length > 500) contentError = "问题描述不能超过 500 个字。";
    this.setData({ contentError });
    return !contentError;
  },
  async chooseImages() {
    if (this.data.submitting) return;
    const remaining = 3 - this.data.images.length;
    if (remaining <= 0) return;
    try {
      const paths = await this.selectImagePaths(remaining);
      const images = this.data.images.concat(paths.map((path) => ({ path, fileId: "" }))).slice(0, 3);
      this.setData({ images });
    } catch (error) {
      const message = String(error && (error.errMsg || error.message) || "");
      if (!/cancel/i.test(message)) wx.showToast({ title: "暂时无法选择图片", icon: "none" });
    }
  },
  selectImagePaths(count) {
    return new Promise((resolve, reject) => {
      if (wx.chooseMedia) {
        wx.chooseMedia({
          count,
          mediaType: ["image"],
          sourceType: ["album", "camera"],
          sizeType: ["compressed"],
          success: (result) => resolve((result.tempFiles || []).map((item) => item.tempFilePath)),
          fail: reject
        });
        return;
      }
      wx.chooseImage({
        count,
        sourceType: ["album", "camera"],
        sizeType: ["compressed"],
        success: (result) => resolve(result.tempFilePaths || []),
        fail: reject
      });
    });
  },
  previewImage(event) {
    const index = Number(event.currentTarget.dataset.index || 0);
    const urls = this.data.images.map((item) => item.path);
    wx.previewImage({ current: urls[index], urls });
  },
  removeImage(event) {
    if (this.data.submitting) return;
    const index = Number(event.currentTarget.dataset.index);
    const images = this.data.images.filter((item, itemIndex) => itemIndex !== index);
    this.setData({ images });
  },
  async uploadImages() {
    const images = this.data.images.slice();
    for (let index = 0; index < images.length; index += 1) {
      if (!images[index].fileId) {
        images[index] = {
          ...images[index],
          fileId: await store.uploadFeedbackImage(images[index].path, this.data.requestId, index)
        };
        this.setData({ images: images.slice() });
      }
    }
    return images.map((item) => item.fileId);
  },
  async submit() {
    if (this.data.submitting || !this.validateContent()) return;
    this.setData({ submitting: true });
    try {
      const imageFileIds = await this.uploadImages();
      await store.submitFeedback({
        requestId: this.data.requestId,
        category: this.data.category,
        content: this.data.content,
        imageFileIds,
        context: this.data.context
      });
      wx.showToast({ title: "感谢反馈，我们已收到", icon: "success", duration: 1200 });
      this.successTimer = setTimeout(() => {
        const pages = getCurrentPages();
        if (pages.length > 1) wx.navigateBack();
        else wx.reLaunch({ url: "/pages/index/index" });
      }, 900);
    } catch (error) {
      wx.showToast({ title: error.message || "提交失败，请稍后重试", icon: "none" });
      this.setData({ submitting: false });
    }
  }
});
