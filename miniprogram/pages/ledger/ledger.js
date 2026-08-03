const store = require("../../utils/store");
const theme = require("../../utils/theme");

function accountName(account, members) {
  if (account === "table") return "桌上";
  const member = members.find((item) => item.id === account.replace("member:", ""));
  return member ? member.nickname : "未知成员";
}

Page({
  data: {
    roomId: "",
    room: null,
    members: [],
    currentMemberId: "",
    rawTransfers: [],
    items: [],
    cursor: "",
    hasMore: true,
    loading: false,
    loadingMore: false,
    canUndo: false,
    operating: false,
    ...theme.pageData()
  },
  onLoad(query) {
    this.setData({ roomId: query.roomId });
  },
  onShow() {
    theme.applyToPage(this);
    this.refresh();
  },
  async refresh() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const results = await Promise.all([
        store.roomState(this.data.roomId, { recentLimit: 0 }),
        store.transferPage(this.data.roomId, { limit: 30 })
      ]);
      const data = results[0];
      const page = results[1];
      this.setData({
        room: data.room,
        members: data.members,
        currentMemberId: data.currentMemberId,
        rawTransfers: page.items,
        cursor: page.nextCursor,
        hasMore: page.hasMore
      });
      this.updateItems();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ loading: false });
    }
  },
  updateItems() {
    const transfers = this.data.rawTransfers;
    const reversedIds = new Set(transfers
      .filter((item) => item.status === "active" && item.reversesTransferId)
      .map((item) => item.reversesTransferId));
    const items = transfers.map((transfer) => ({
      ...transfer,
      title: accountName(transfer.fromAccount, this.data.members) + " → " + accountName(transfer.toAccount, this.data.members),
      amountText: store.formatYuan(transfer.amountCents),
      createdByMe: transfer.createdByMemberId === this.data.currentMemberId,
      canCorrect: transfer.createdByMemberId === this.data.currentMemberId
        && transfer.status === "active"
        && !transfer.reversedByTransferId
        && !reversedIds.has(transfer.id),
      statusText: transfer.status === "active" ? (transfer.reversesTransferId ? "修正流水" : "有效") : "已撤销"
    }));
    const ownRecent = transfers.find((transfer) => transfer.createdByMemberId === this.data.currentMemberId && transfer.status === "active");
    this.setData({
      items,
      canUndo: Boolean(ownRecent && Date.now() - new Date(ownRecent.createdAt).getTime() <= 5000)
    });
  },
  async loadMore() {
    if (this.data.loadingMore || !this.data.hasMore) return;
    this.setData({ loadingMore: true });
    try {
      const page = await store.transferPage(this.data.roomId, { limit: 30, cursor: this.data.cursor });
      this.setData({
        rawTransfers: this.data.rawTransfers.concat(page.items),
        cursor: page.nextCursor,
        hasMore: page.hasMore
      });
      this.updateItems();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ loadingMore: false });
    }
  },
  onReachBottom() {
    this.loadMore();
  },
  async undoRecent() {
    if (this.data.operating) return;
    this.setData({ operating: true });
    try {
      await store.undoRecent(this.data.roomId);
      wx.showToast({ title: "已撤销", icon: "none" });
      await this.refresh();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ operating: false });
    }
  },
  async correct(event) {
    if (this.data.operating) return;
    this.setData({ operating: true });
    try {
      await store.reverseTransfer(this.data.roomId, event.currentTarget.dataset.id);
      wx.showToast({ title: "已生成修正流水", icon: "none" });
      await this.refresh();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ operating: false });
    }
  }
});
