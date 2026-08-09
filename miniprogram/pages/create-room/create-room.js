const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: {
    roomName: "今晚牌局",
    nickname: "",
    avatarUrl: "",
    avatarText: "玩",
    avatarColor: "#2F6B4A",
    avatarBackground: "",
    submitting: false,
    ...theme.pageData()
  },
  async onLoad() {
    const app = getApp();
    if (app.globalData.bootstrapPromise) await app.globalData.bootstrapPromise;
    const user = store.profile();
    this.setData({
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
  async createRoom() {
    if (this.data.submitting) return;
    if (!String(this.data.nickname || "").trim()) {
      wx.showToast({ title: "请填写昵称", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    try {
      await store.saveProfile({ nickname: this.data.nickname, avatarUrl: this.data.avatarUrl });
      const result = await store.createRoom({ name: this.data.roomName });
      wx.showModal({
        title: "房间已创建",
        content: "房码 " + result.room.roomCode + "，分享给同桌的人即可加入。",
        showCancel: false,
        success: () => wx.redirectTo({ url: "/pages/room/room?roomId=" + result.room.id })
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
