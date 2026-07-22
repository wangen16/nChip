const store = require("../../utils/store");
const theme = require("../../utils/theme");

function accountName(account, members) {
  if (account === "table") return "桌上";
  const memberId = account.replace("member:", "");
  const member = members.find((item) => item.id === memberId);
  return member ? member.nickname : "未知成员";
}

Page({
  data: { roomId: "", room: null, members: [], settlement: null, recent: [], canUndo: false, ...theme.pageData() },
  onLoad(query) {
    this.setData({ roomId: query.roomId });
    wx.showShareMenu({ withShareTicket: false });
  },
  onShow() {
    theme.applyToPage(this);
    this.refresh();
  },
  onShareAppMessage() {
    return { title: this.data.room.name + " · nChip 记一笔结算", path: "/pages/join-room/join-room?roomCode=" + this.data.room.roomCode };
  },
  refresh() {
    const data = store.roomState(this.data.roomId);
    if (!data) return;
    const now = Date.now();
    const currentMemberId = data.currentMemberId;
    const members = data.members.map((member) => {
      const netCents = data.settlement.playerNetCents[member.id] || 0;
      return { ...member, avatarText: member.nickname.slice(0, 1), netCents, netText: store.formatYuan(netCents), isWin: netCents >= 0 };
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
      members,
      settlement: data.settlement,
      tableBalanceText: store.formatYuan(data.settlement.tableBalanceCents),
      recent,
      canUndo: Boolean(ownRecent && now - new Date(ownRecent.createdAt).getTime() <= 5000)
    });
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
  undoRecent() {
    try {
      store.undoRecent(this.data.room.id);
      wx.showToast({ title: "已撤销最近一笔", icon: "none" });
      this.refresh();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },
  copyCode() {
    wx.setClipboardData({ data: this.data.room.roomCode });
  }
});
