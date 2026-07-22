const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: {
    roomName: "今晚牌局",
    nickname: "我",
    ...theme.pageData()
  },
  onLoad() {
    this.setData({ nickname: store.profile().nickname });
  },
  onShow() {
    theme.applyToPage(this);
  },
  onInput(event) {
    this.setData({ [event.currentTarget.dataset.key]: event.detail.value });
  },
  createRoom() {
    const room = store.createRoom({
      name: this.data.roomName,
      nickname: this.data.nickname
    });
    wx.showModal({
      title: "房间已创建",
      content: "房码 " + room.roomCode + "，分享给同桌的人即可加入。",
      showCancel: false,
      success: () => wx.redirectTo({ url: "/pages/room/room?roomId=" + room.id })
    });
  }
});
