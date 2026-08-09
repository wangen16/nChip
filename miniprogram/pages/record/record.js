const store = require("../../utils/store");
const theme = require("../../utils/theme");

Page({
  data: {
    roomId: "",
    room: null,
    mode: "pay",
    members: [],
    toMemberId: "",
    selectedTarget: {},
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
    this.pendingRequest = store.pendingRecord(query.roomId);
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
        avatarText: store.avatarText(member.nickname),
        avatarBackground: store.avatarBackground(member.id, member.avatarColor)
      }));
      const toMemberId = this.data.toMemberId || (members[0] && members[0].id) || "";
      this.setData({
        room: data.room,
        members,
        toMemberId,
        selectedTarget: members.find((member) => member.id === toMemberId) || {},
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
    this.setData({
      toMemberId: value || "",
      targetTable: !value,
      selectedTarget: value ? this.data.members.find((member) => member.id === value) || {} : {}
    });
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
    if (this.data.mode === "pay" && !this.data.targetTable && !this.data.toMemberId) {
      wx.showToast({ title: "请选择收款人", icon: "none" });
      return;
    }
    this.setData({ submitting: true });
    const signature = [
      this.data.mode,
      this.data.targetTable ? "table" : this.data.toMemberId,
      String(this.data.amount || "").trim(),
      String(this.data.remark || "").trim()
    ].join("|");
    if (!this.pendingRequest || this.pendingRequest.signature !== signature) {
      this.pendingRequest = store.savePendingRecord({
        roomId: this.data.roomId,
        signature,
        requestId: (this.data.mode === "collect" ? "collect_" : "pay_") + Date.now() + "_" + Math.floor(Math.random() * 100000),
        createdAt: Date.now()
      });
    }
    const requestId = this.pendingRequest.requestId;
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
      store.clearPendingRecord(requestId);
      this.pendingRequest = null;
      wx.showToast({ title: "已记入账本", icon: "success" });
      setTimeout(() => wx.navigateBack(), 400);
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
      this.setData({ submitting: false });
    }
  }
});
