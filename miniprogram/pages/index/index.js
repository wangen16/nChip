const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: { rooms: [], nickname: "我", ...theme.pageData() },
  onShow() {
    theme.applyToPage(this);
    const user = store.profile();
    const rooms = store.roomSummaries().map((item) => ({
      ...item.room,
      recordCount: item.settlement.activeTransferCount,
      netText: store.formatYuan(item.settlement.playerNetCents[item.currentMemberId] || 0),
      isWin: (item.settlement.playerNetCents[item.currentMemberId] || 0) >= 0
    }));
    this.setData({ rooms, nickname: user.nickname });
  },
  quickCreate() {
    const result = store.createRoom({ name: "今晚牌局", nickname: this.data.nickname });
    wx.redirectTo({ url: "/pages/room/room?roomId=" + result.room.id });
  },
  goCreate() {
    wx.navigateTo({ url: "/pages/create-room/create-room" });
  },
  goJoin() {
    wx.navigateTo({ url: "/pages/join-room/join-room" });
  },
  openRoom(event) {
    wx.navigateTo({ url: "/pages/room/room?roomId=" + event.currentTarget.dataset.id });
  },
  setThemeMode(event) {
    theme.setMode(event.currentTarget.dataset.mode);
  }
});
