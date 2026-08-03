const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: { rooms: [], nickname: "", loading: true, creating: false, ...theme.pageData() },
  async onShow() {
    theme.applyToPage(this);
    await this.refresh();
  },
  async refresh() {
    this.setData({ loading: true });
    try {
      const app = getApp();
      if (app.globalData.bootstrapPromise) await app.globalData.bootstrapPromise;
      const user = store.profile();
      const summaries = await store.roomSummaries();
      const rooms = summaries.map((item) => ({
        ...item.room,
        recordCount: item.settlement.activeTransferCount,
        netText: store.formatYuan(item.settlement.playerNetCents[item.currentMemberId] || 0),
        isWin: (item.settlement.playerNetCents[item.currentMemberId] || 0) >= 0
      }));
      this.setData({ rooms, nickname: user.nickname || "尚未设置", loading: false });
    } catch (error) {
      const rooms = store.cachedRooms().map((item) => ({
        ...item.room,
        recordCount: item.settlement.activeTransferCount,
        netText: store.formatYuan(item.settlement.playerNetCents[item.currentMemberId] || 0),
        isWin: (item.settlement.playerNetCents[item.currentMemberId] || 0) >= 0
      }));
      this.setData({ rooms, nickname: store.profile().nickname || "尚未设置", loading: false });
      wx.showToast({ title: error.message, icon: "none" });
    }
  },
  async quickCreate() {
    if (this.data.creating) return;
    if (!store.profile().nickname) {
      wx.navigateTo({ url: "/pages/create-room/create-room" });
      return;
    }
    this.setData({ creating: true });
    try {
      const result = await store.createRoom({ name: "今晚牌局" });
      wx.redirectTo({ url: "/pages/room/room?roomId=" + result.room.id });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ creating: false });
    }
  },
  goCreate() {
    wx.navigateTo({ url: "/pages/create-room/create-room" });
  },
  goJoin() {
    wx.navigateTo({ url: "/pages/join-room/join-room" });
  },
  goFeedback() {
    wx.navigateTo({ url: "/pages/feedback/feedback?sourcePage=pages%2Findex%2Findex" });
  },
  openRoom(event) {
    wx.navigateTo({ url: "/pages/room/room?roomId=" + event.currentTarget.dataset.id });
  }
});
