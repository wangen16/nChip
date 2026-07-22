const store = require("../../utils/store");
const theme = require("../../utils/theme");

function accountName(account, members) {
  if (account === "table") return "桌上";
  const member = members.find((item) => item.id === account.replace("member:", ""));
  return member ? member.nickname : "未知成员";
}

Page({
  data: { roomId: "", room: null, items: [], canUndo: false, ...theme.pageData() },
  onLoad(query) {
    this.setData({ roomId: query.roomId });
  },
  onShow() {
    theme.applyToPage(this);
    this.refresh();
  },
  refresh() {
    const data = store.roomState(this.data.roomId);
    if (!data) return;
    const currentMemberId = data.currentMemberId;
    const items = data.transfers.map((transfer) => ({
      ...transfer,
      title: accountName(transfer.fromAccount, data.members) + " → " + accountName(transfer.toAccount, data.members),
      amountText: store.formatYuan(transfer.amountCents),
      createdByMe: transfer.createdByMemberId === currentMemberId,
      canCorrect: transfer.createdByMemberId === currentMemberId && transfer.status === "active" && !data.transfers.some((item) => item.reversesTransferId === transfer.id && item.status === "active"),
      statusText: transfer.status === "active" ? (transfer.reversesTransferId ? "修正流水" : "有效") : "已撤销"
    }));
    const ownRecent = data.transfers.find((transfer) => transfer.createdByMemberId === currentMemberId && transfer.status === "active");
    this.setData({ room: data.room, items, canUndo: Boolean(ownRecent && Date.now() - new Date(ownRecent.createdAt).getTime() <= 5000) });
  },
  undoRecent() {
    try {
      store.undoRecent(this.data.roomId);
      wx.showToast({ title: "已撤销", icon: "none" });
      this.refresh();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },
  correct(event) {
    try {
      store.reverseTransfer(this.data.roomId, event.currentTarget.dataset.id);
      wx.showToast({ title: "已生成修正流水", icon: "none" });
      this.refresh();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  }
});
