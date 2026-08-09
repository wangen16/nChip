const store = require("../../utils/store");
const theme = require("../../utils/theme");
const roomCode = require("../../utils/room-code");

Page({
  data: {
    roomCode: "",
    nickname: "",
    avatarUrl: "",
    avatarText: "玩",
    avatarColor: "#2F6B4A",
    avatarBackground: "",
    submitting: false,
    ...theme.pageData()
  },
  async onLoad(query) {
    const app = getApp();
    if (app.globalData.bootstrapPromise) await app.globalData.bootstrapPromise;
    const user = store.profile();
    this.setData({
      roomCode: roomCode.roomCodeFromQuery(query),
      nickname: user.nickname || "",
      avatarUrl: user.avatarUrl || "",
      avatarText: user.avatarText,
      avatarColor: user.avatarColor || "#2F6B4A",
      avatarBackground: store.avatarBackground(user.id || user.nickname, user.avatarColor || "#2F6B4A")
    });
  },
  onShow() {
    theme.applyToPage(this);
  },
  onInput(event) {
    const key = event.currentTarget.dataset.key;
    const value = event.detail.value;
    this.setData({
      [key]: value,
      ...(key === "nickname" ? {
        avatarText: store.avatarText(value),
        avatarBackground: store.avatarBackground(value, this.data.avatarColor)
      } : {})
    });
  },
  onChooseAvatar(event) {
    this.setData({ avatarUrl: event.detail.avatarUrl });
  },
  scanCode() {
    wx.scanCode({
      scanType: ["qrCode"],
      success: (result) => {
        const value = roomCode.roomCodeFromScanResult(result);
        if (!value) {
          wx.showToast({ title: "没有识别到 nChip 房码", icon: "none" });
          return;
        }
        this.setData({ roomCode: value });
      },
      fail: (error) => {
        if (!error || !/cancel/i.test(error.errMsg || "")) {
          wx.showToast({ title: "扫码失败，请输入房码", icon: "none" });
        }
      }
    });
  },
  async joinRoom() {
    if (this.data.submitting) return;
    if (!String(this.data.nickname || "").trim()) {
      wx.showToast({ title: "请填写昵称", icon: "none" });
      return;
    }
    if (!String(this.data.roomCode || "").trim()) {
      wx.showToast({ title: "请输入房码", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      await store.saveProfile({ nickname: this.data.nickname, avatarUrl: this.data.avatarUrl });
      const result = await store.joinRoom(this.data.roomCode);
      wx.redirectTo({ url: "/pages/room/room?roomId=" + result.room.id });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
