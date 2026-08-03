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
    submitting: false,
    ...theme.pageData()
  },
  async onLoad(query) {
    this.setData({ roomId: query.roomId, mode: query.mode === "collect" ? "collect" : "pay" });
    await this.refresh();
  },
  onShow() {
    theme.applyToPage(this);
  },
  async refresh() {
    try {
      const data = await store.roomState(this.data.roomId);
      const members = data.members.filter((member) => member.id !== data.currentMemberId).map((member) => ({
        ...member,
        avatarText: store.firstCharacter(member.nickname)
      }));
      this.setData({
        room: data.room,
        members,
        toMemberId: this.data.toMemberId || (members[0] && members[0].id) || "",
        tableBalanceText: store.formatYuan(data.settlement.tableBalanceCents)
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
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
  async saveRecord() {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    const requestId = (this.data.mode === "collect" ? "collect_" : "pay_") + Date.now() + "_" + Math.floor(Math.random() * 100000);
    try {
      if (this.data.mode === "collect") {
        await store.collectTable(this.data.roomId, { amount: this.data.amount, requestId, remark: this.data.remark });
      } else {
        await store.recordPayment(this.data.roomId, {
          toMemberId: this.data.targetTable ? "" : this.data.toMemberId,
          amount: this.data.amount,
          requestId,
          remark: this.data.remark
        });
      }
      wx.showToast({ title: "已记入账本", icon: "success" });
      setTimeout(() => wx.navigateBack(), 400);
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
      this.setData({ submitting: false });
    }
  }
});
