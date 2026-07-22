const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: { roomCode: "", nickname: "", avatarText: "N", ...theme.pageData() },
  onLoad(query) {
    const nickname = store.profile().nickname;
    this.setData({ roomCode: query.roomCode || "", nickname, avatarText: nickname.slice(0, 1) });
  },
  onShow() {
    theme.applyToPage(this);
  },
  onInput(event) {
    const value = event.detail.value;
    this.setData({
      [event.currentTarget.dataset.key]: value,
      avatarText: event.currentTarget.dataset.key === "nickname" ? (value ? value.slice(0, 1) : "N") : this.data.avatarText
    });
  },
  scanCode() {
    wx.scanCode({
      success: (res) => this.setData({ roomCode: res.result })
    });
  },
  joinRoom() {
    if (!this.data.nickname) {
      wx.showToast({ title: "请输入牌桌昵称", icon: "none" });
      return;
    }
    try {
      const result = store.joinRoom(this.data.roomCode, this.data.nickname);
      wx.redirectTo({ url: "/pages/room/room?roomId=" + result.room.id });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  }
});
