const store = require("../../utils/store");
const theme = require("../../utils/theme");

function accountName(account, members) {
  if (account === "table") return "桌上";
  const memberId = account.replace("member:", "");
  const member = members.find((item) => item.id === memberId);
  return member ? member.nickname : "未知成员";
}

Page({
  data: {
    roomId: "",
    roomPreview: null,
    room: null,
    members: [],
    settlement: null,
    recent: [],
    loadingRows: [1, 2, 3],
    canUndo: false,
    refreshing: false,
    loadError: "",
    loadErrorCode: "",
    ...theme.pageData()
  },
  onLoad(query) {
    const roomId = query.roomId;
    const cached = store.cachedRooms().find((item) => {
      const room = item.room || item;
      return room.id === roomId;
    });
    this.setData({
      roomId,
      roomPreview: cached ? cached.room || cached : null
    });
    wx.showShareMenu({ withShareTicket: false });
  },
  onShow() {
    theme.applyToPage(this);
    this.refresh(true);
    this.stopPolling();
    this.pollTimer = setInterval(() => this.refresh(false), 5000);
  },
  onHide() {
    this.stopPolling();
  },
  onUnload() {
    this.stopPolling();
  },
  stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  },
  onShareAppMessage() {
    const room = this.data.room || {};
    return { title: (room.name || "nChip 牌局") + " · nChip 记一笔结算", path: "/pages/join-room/join-room?roomCode=" + (room.roomCode || "") };
  },
  async refresh(showError) {
    if (this.data.refreshing) return;
    this.setData({ refreshing: true, loadError: this.data.room ? this.data.loadError : "" });
    try {
      const data = await store.roomState(this.data.roomId);
      const now = Date.now();
      const currentMemberId = data.currentMemberId;
      const members = data.members.map((member) => {
        const netCents = data.settlement.playerNetCents[member.id] || 0;
        return {
          ...member,
          avatarText: store.firstCharacter(member.nickname),
          netCents,
          netText: store.formatYuan(netCents),
          isWin: netCents >= 0
        };
      });
      const recent = data.transfers.slice(0, 5).map((transfer) => ({
        ...transfer,
        title: accountName(transfer.fromAccount, data.members) + " → " + accountName(transfer.toAccount, data.members),
        amountText: store.formatYuan(transfer.amountCents),
        isVoided: transfer.status !== "active"
      }));
      const ownRecent = data.transfers.find((transfer) => transfer.createdByMemberId === currentMemberId && transfer.status === "active");
      this.setData({
        room: data.room,
        roomPreview: data.room,
        members,
        settlement: data.settlement,
        tableBalanceText: store.formatYuan(data.settlement.tableBalanceCents),
        recent,
        canUndo: Boolean(ownRecent && now - new Date(ownRecent.createdAt).getTime() <= 5000),
        loadError: "",
        loadErrorCode: ""
      });
    } catch (error) {
      if (!this.data.room) {
        this.setData({
          loadError: error.message || "网络连接失败，请稍后重试",
          loadErrorCode: error.code || "UNKNOWN_ERROR"
        });
      }
      if (showError) wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ refreshing: false });
    }
  },
  retryLoad() {
    this.refresh(true);
  },
  goErrorFeedback() {
    const query = [
      "sourcePage=" + encodeURIComponent("pages/room/room"),
      "roomId=" + encodeURIComponent(this.data.roomId || ""),
      "errorCode=" + encodeURIComponent(this.data.loadErrorCode || ""),
      "errorMessage=" + encodeURIComponent(String(this.data.loadError || "").slice(0, 240))
    ].join("&");
    wx.navigateTo({ url: "/pages/feedback/feedback?" + query });
  },
  goRecord() {
    wx.navigateTo({ url: "/pages/record/record?roomId=" + this.data.room.id });
  },
  goCollect() {
    wx.navigateTo({ url: "/pages/record/record?roomId=" + this.data.room.id + "&mode=collect" });
  },
  goLedger() {
    wx.navigateTo({ url: "/pages/ledger/ledger?roomId=" + this.data.room.id });
  },
  goSettlement() {
    wx.navigateTo({ url: "/pages/settlement/settlement?roomId=" + this.data.room.id });
  },
  async undoRecent() {
    try {
      await store.undoRecent(this.data.room.id);
      wx.showToast({ title: "已撤销最近一笔", icon: "none" });
      await this.refresh(true);
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },
  copyCode() {
    wx.setClipboardData({ data: this.data.room.roomCode });
  }
});
