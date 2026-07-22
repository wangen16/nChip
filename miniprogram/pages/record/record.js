const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: {
    roomId: "",
    room: null,
    mode: "pay",
    members: [],
    toMemberId: "",
    targetTable: false,
    amount: "",
    remark: "",
    quickAmounts: ["10", "20", "50", "100"],
    tableBalanceText: "0.00",
    ...theme.pageData()
  },
  onLoad(query) {
    this.setData({ roomId: query.roomId, mode: query.mode === "collect" ? "collect" : "pay" });
    this.refresh();
  },
  onShow() {
    theme.applyToPage(this);
  },
  refresh() {
    const data = store.roomState(this.data.roomId);
    if (!data) return;
    const members = data.members.filter((member) => member.id !== data.currentMemberId).map((member) => ({ ...member, avatarText: member.nickname.slice(0, 1) }));
    this.setData({
      room: data.room,
      members,
      toMemberId: this.data.toMemberId || (members[0] && members[0].id) || "",
      tableBalanceText: store.formatYuan(data.settlement.tableBalanceCents)
    });
  },
  setMode(event) {
    this.setData({ mode: event.currentTarget.dataset.mode });
  },
  chooseTarget(event) {
    const value = event.currentTarget.dataset.id;
    this.setData({ toMemberId: value || "", targetTable: !value });
  },
  setField(event) {
    this.setData({ [event.currentTarget.dataset.key]: event.detail.value });
  },
  useAmount(event) {
    this.setData({ amount: event.currentTarget.dataset.amount });
  },
  collectAll() {
    this.setData({ amount: this.data.tableBalanceText });
  },
  saveRecord() {
    try {
      if (this.data.mode === "collect") {
        store.collectTable(this.data.roomId, { amount: this.data.amount, requestId: "collect_" + Date.now(), remark: this.data.remark });
      } else {
        store.recordPayment(this.data.roomId, {
          toMemberId: this.data.targetTable ? "" : this.data.toMemberId,
          amount: this.data.amount,
          requestId: "pay_" + Date.now(),
          remark: this.data.remark
        });
      }
      wx.showToast({ title: "已记入账本", icon: "success" });
      setTimeout(() => wx.navigateBack(), 400);
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  }
});
