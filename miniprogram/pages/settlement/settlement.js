const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: { roomId: "", room: null, members: [], settlement: null, transfers: [], isOwner: false, closing: false, ...theme.pageData() },
  onLoad(query) {
    this.setData({ roomId: query.roomId });
  },
  onShow() {
    theme.applyToPage(this);
    this.refresh();
  },
  async refresh() {
    try {
      const data = await store.roomState(this.data.roomId);
      const memberMap = {};
      data.members.forEach((member) => { memberMap[member.id] = member.nickname; });
      const members = data.members.map((member) => {
        const netCents = data.settlement.playerNetCents[member.id] || 0;
        return { ...member, netText: store.formatYuan(netCents), isWin: netCents >= 0 };
      });
      const transfers = data.settlement.minimizedTransfers.map((transfer) => ({
        ...transfer,
        fromName: memberMap[transfer.fromMemberId],
        toName: memberMap[transfer.toMemberId],
        amountText: store.formatYuan(transfer.amountCents)
      }));
      this.setData({
        room: data.room,
        members,
        settlement: data.settlement,
        transfers,
        tableBalanceText: store.formatYuan(data.settlement.tableBalanceCents),
        isOwner: data.currentMemberId === data.room.ownerMemberId
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },
  async closeRoom() {
    if (this.data.closing) return;
    this.setData({ closing: true });
    try {
      await store.closeRoom(this.data.roomId);
      wx.showToast({ title: "房间已结束", icon: "success" });
      await this.refresh();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ closing: false });
    }
  }
});
