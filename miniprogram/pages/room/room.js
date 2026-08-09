const store = require("../../utils/store");
const theme = require("../../utils/theme");
const NORMAL_POLL_DELAY = 3000;

function nextFailedPollDelay(currentDelay) {
  if (currentDelay <= 3000) return 6000;
  if (currentDelay <= 6000) return 12000;
  return 30000;
}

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
    stateVersion: null,
    loadingRows: [1, 2, 3],
    canUndo: false,
    qrVisible: false,
    qrLoading: false,
    qrCodeUrl: "",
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
    this.stopPolling();
    this.pollingActive = true;
    this.pollDelay = NORMAL_POLL_DELAY;
    this.refresh(!this.data.room, Boolean(this.data.room)).finally(() => this.schedulePoll());
  },
  onHide() {
    this.stopPolling();
  },
  onUnload() {
    this.stopPolling();
  },
  stopPolling() {
    this.pollingActive = false;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  },
  schedulePoll() {
    if (!this.pollingActive || this.pollTimer) return;
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      const succeeded = await this.refresh(false, true);
      this.pollDelay = succeeded ? NORMAL_POLL_DELAY : nextFailedPollDelay(this.pollDelay || NORMAL_POLL_DELAY);
      this.schedulePoll();
    }, this.pollDelay || NORMAL_POLL_DELAY);
  },
  onShareAppMessage() {
    const room = this.data.room || {};
    return { title: (room.name || "nChip 牌局") + " · nChip 记一笔结算", path: "/pages/join-room/join-room?roomCode=" + (room.roomCode || "") };
  },
  async refresh(showError, incremental) {
    if (this.data.refreshing) return true;
    this.setData({ refreshing: true, loadError: this.data.room ? this.data.loadError : "" });
    try {
      const options = incremental && this.data.stateVersion !== null
        ? { knownStateVersion: this.data.stateVersion }
        : {};
      const data = await store.roomState(this.data.roomId, options);
      if (data.stateVersion !== undefined
        && this.data.stateVersion !== null
        && Number(data.stateVersion) < Number(this.data.stateVersion)) {
        return true;
      }
      if (data.unchanged) {
        this.setData({
          stateVersion: data.stateVersion === undefined ? this.data.stateVersion : data.stateVersion,
          loadError: "",
          loadErrorCode: ""
        });
        return true;
      }
      const now = Date.now();
      const currentMemberId = data.currentMemberId;
      const members = data.members.map((member) => {
        const netCents = data.settlement.playerNetCents[member.id] || 0;
        return {
          ...member,
          avatarText: store.avatarText(member.nickname),
          avatarBackground: store.avatarBackground(member.id, member.avatarColor),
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
        stateVersion: data.stateVersion === undefined ? this.data.stateVersion : data.stateVersion,
        roomPreview: data.room,
        members,
        settlement: data.settlement,
        tableBalanceText: store.formatYuan(data.settlement.tableBalanceCents),
        recent,
        canUndo: Boolean(ownRecent && now - new Date(ownRecent.createdAt).getTime() <= 5000),
        loadError: "",
        loadErrorCode: ""
      });
      return true;
    } catch (error) {
      if (!this.data.room) {
        this.setData({
          loadError: error.message || "网络连接失败，请稍后重试",
          loadErrorCode: error.code || "UNKNOWN_ERROR"
        });
      }
      if (showError) wx.showToast({ title: error.message, icon: "none" });
      return false;
    } finally {
      this.setData({ refreshing: false });
    }
  },
  retryLoad() {
    this.refresh(true, false);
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
  async showQrCode() {
    this.setData({ qrVisible: true });
    if (this.data.qrCodeUrl || this.data.qrLoading) return;
    this.setData({ qrLoading: true });
    try {
      const result = await store.roomQrCode(this.data.room.id);
      this.setData({ qrCodeUrl: result.url });
    } catch (error) {
      this.setData({ qrVisible: false });
      wx.showToast({ title: error.message || "二维码加载失败", icon: "none" });
    } finally {
      this.setData({ qrLoading: false });
    }
  },
  hideQrCode() {
    this.setData({ qrVisible: false });
  },
  keepQrOpen() {},
  previewQrCode() {
    if (this.data.qrCodeUrl) wx.previewImage({ urls: [this.data.qrCodeUrl] });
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
