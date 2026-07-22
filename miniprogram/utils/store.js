const calc = require("./calc");

const KEY = "nchip_state_v3";
const PROFILE_KEY = "nchip_profile_v1";
const DAY_MS = 24 * 60 * 60 * 1000;

function now() {
  return new Date().toISOString();
}

function id(prefix) {
  return prefix + "_" + Date.now() + "_" + Math.floor(Math.random() * 100000);
}

function localOpenId() {
  let openId = wx.getStorageSync("nchip_local_openid");
  if (!openId) {
    openId = id("local_openid");
    wx.setStorageSync("nchip_local_openid", openId);
  }
  return openId;
}

function defaultState() {
  return {
    rooms: [],
    members: [],
    transfers: [],
    recentRoomIds: [],
    currentMemberByRoom: {}
  };
}

function load() {
  const saved = wx.getStorageSync(KEY);
  const state = saved && saved.rooms ? saved : defaultState();
  expireRooms(state);
  return state;
}

function save(state) {
  expireRooms(state);
  wx.setStorageSync(KEY, state);
  return state;
}

function profile() {
  return wx.getStorageSync(PROFILE_KEY) || { nickname: "我" };
}

function saveProfile(nickname) {
  const value = { nickname: String(nickname || "我").trim().slice(0, 12) || "我" };
  wx.setStorageSync(PROFILE_KEY, value);
  return value;
}

function expireRooms(state) {
  const timestamp = Date.now();
  state.rooms.forEach((room) => {
    if (room.status === "active" && timestamp - new Date(room.lastActiveAt).getTime() > DAY_MS) {
      room.status = "expired";
      room.expiredAt = now();
    }
  });
}

function touchRoom(state, room) {
  room.lastActiveAt = now();
  room.expiresAt = new Date(Date.now() + DAY_MS).toISOString();
}

function rememberRoom(state, roomId) {
  state.recentRoomIds = [roomId].concat(state.recentRoomIds.filter((idValue) => idValue !== roomId)).slice(0, 10);
}

function getRoom(state, roomId) {
  return state.rooms.find((room) => room.id === roomId || room.roomCode === roomId);
}

function roomState(roomId) {
  const state = load();
  const room = getRoom(state, roomId);
  if (!room) return null;
  const members = state.members.filter((member) => member.roomId === room.id);
  const transfers = state.transfers.filter((transfer) => transfer.roomId === room.id);
  const settlement = calc.buildSettlement(room, members, transfers);
  return {
    state,
    room,
    members,
    transfers,
    settlement,
    currentMemberId: state.currentMemberByRoom[room.id] || ""
  };
}

function createRoom(payload) {
  const state = load();
  const user = saveProfile(payload.nickname || profile().nickname);
  const ownerMemberId = id("member");
  const createdAt = now();
  const room = {
    id: id("room"),
    roomCode: String(Math.floor(100000 + Math.random() * 900000)),
    name: String(payload.name || "今晚牌局").trim().slice(0, 20) || "今晚牌局",
    ownerMemberId,
    status: "active",
    createdAt,
    lastActiveAt: createdAt,
    expiresAt: new Date(Date.now() + DAY_MS).toISOString()
  };
  const member = {
    id: ownerMemberId,
    roomId: room.id,
    openid: localOpenId(),
    nickname: user.nickname,
    avatarUrl: "",
    status: "active",
    joinedAt: createdAt
  };
  state.rooms.unshift(room);
  state.members.push(member);
  state.currentMemberByRoom[room.id] = member.id;
  rememberRoom(state, room.id);
  save(state);
  return { room, member };
}

function joinRoom(roomCode, nickname) {
  const state = load();
  const room = getRoom(state, roomCode);
  if (!room) throw new Error("没有找到这个房间");
  if (room.status !== "active") throw new Error("房间已结束或已过期");
  const user = saveProfile(nickname || profile().nickname);
  const members = state.members.filter((member) => member.roomId === room.id);
  let member = members.find((item) => item.openid === localOpenId());
  if (!member) {
    if (members.length >= 12) throw new Error("房间已满，最多 12 人");
    member = { id: id("member"), roomId: room.id, openid: localOpenId(), nickname: user.nickname, avatarUrl: "", status: "active", joinedAt: now() };
    state.members.push(member);
  }
  state.currentMemberByRoom[room.id] = member.id;
  touchRoom(state, room);
  rememberRoom(state, room.id);
  save(state);
  return { room, member };
}

function assertActiveRoom(state, roomId) {
  const room = getRoom(state, roomId);
  if (!room || room.status !== "active") throw new Error("房间不可继续记账");
  return room;
}

function currentMember(state, roomId) {
  const member = state.members.find((item) => item.id === state.currentMemberByRoom[roomId]);
  if (!member) throw new Error("请重新加入房间");
  return member;
}

function toCents(value) {
  const normalized = String(value || "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) throw new Error("请输入正确金额");
  const cents = Math.round(Number(normalized) * 100);
  if (cents <= 0) throw new Error("金额必须大于 0");
  return cents;
}

function makeTransfer(state, room, transfer) {
  const duplicate = state.transfers.find((item) => item.roomId === room.id && item.requestId === transfer.requestId);
  if (duplicate) return duplicate;
  state.transfers.unshift(transfer);
  touchRoom(state, room);
  rememberRoom(state, room.id);
  save(state);
  return transfer;
}

function recordPayment(roomId, payload) {
  const state = load();
  const room = assertActiveRoom(state, roomId);
  const payer = currentMember(state, room.id);
  const toAccount = payload.toMemberId ? "member:" + payload.toMemberId : calc.TABLE_ACCOUNT;
  if (toAccount === "member:" + payer.id) throw new Error("不能付给自己");
  if (payload.toMemberId && !state.members.some((item) => item.id === payload.toMemberId && item.roomId === room.id)) throw new Error("收款人不在房间内");
  return makeTransfer(state, room, {
    id: id("transfer"),
    roomId: room.id,
    fromAccount: "member:" + payer.id,
    toAccount,
    amountCents: toCents(payload.amount),
    createdByMemberId: payer.id,
    requestId: payload.requestId || id("request"),
    remark: String(payload.remark || "").trim().slice(0, 40),
    status: "active",
    createdAt: now()
  });
}

function collectTable(roomId, payload) {
  const state = load();
  const room = assertActiveRoom(state, roomId);
  const collector = currentMember(state, room.id);
  const transfers = state.transfers.filter((item) => item.roomId === room.id);
  const balance = calc.calculateBalances(state.members.filter((item) => item.roomId === room.id), transfers).tableBalanceCents;
  const amountCents = payload.mode === "all" ? balance : toCents(payload.amount);
  if (amountCents <= 0 || amountCents > balance) throw new Error("桌上筹码不足");
  return makeTransfer(state, room, {
    id: id("transfer"),
    roomId: room.id,
    fromAccount: calc.TABLE_ACCOUNT,
    toAccount: "member:" + collector.id,
    amountCents,
    createdByMemberId: collector.id,
    requestId: payload.requestId || id("request"),
    remark: String(payload.remark || "").trim().slice(0, 40),
    status: "active",
    createdAt: now()
  });
}

function undoRecent(roomId) {
  const state = load();
  const room = assertActiveRoom(state, roomId);
  const actor = currentMember(state, room.id);
  const transfer = state.transfers.find((item) => item.roomId === room.id && item.createdByMemberId === actor.id && item.status === "active");
  if (!transfer || Date.now() - new Date(transfer.createdAt).getTime() > 5000) throw new Error("没有可撤销的最近记录");
  transfer.status = "voided";
  transfer.voidedAt = now();
  touchRoom(state, room);
  save(state);
  return transfer;
}

function reverseTransfer(roomId, transferId) {
  const state = load();
  const room = assertActiveRoom(state, roomId);
  const actor = currentMember(state, room.id);
  const original = state.transfers.find((item) => item.id === transferId && item.roomId === room.id);
  if (!original || original.createdByMemberId !== actor.id || original.status !== "active") throw new Error("只能修正自己创建的有效记录");
  if (state.transfers.some((item) => item.reversesTransferId === original.id && item.status === "active")) throw new Error("该记录已修正");
  return makeTransfer(state, room, {
    id: id("transfer"),
    roomId: room.id,
    fromAccount: original.toAccount,
    toAccount: original.fromAccount,
    amountCents: original.amountCents,
    createdByMemberId: actor.id,
    requestId: id("request"),
    remark: "修正上一笔",
    reversesTransferId: original.id,
    status: "active",
    createdAt: now()
  });
}

function closeRoom(roomId) {
  const state = load();
  const room = assertActiveRoom(state, roomId);
  const actor = currentMember(state, room.id);
  if (actor.id !== room.ownerMemberId) throw new Error("只有创建者可以结束房间");
  const bundle = roomState(room.id);
  if (bundle.settlement.tableBalanceCents !== 0) throw new Error("请先收完桌上筹码");
  room.status = "closed";
  room.closedAt = now();
  touchRoom(state, room);
  save(state);
  return room;
}

function roomSummaries() {
  const state = load();
  return state.recentRoomIds.map((roomId) => roomState(roomId)).filter(Boolean).map((bundle) => ({
    room: bundle.room,
    currentMemberId: bundle.currentMemberId,
    settlement: bundle.settlement
  }));
}

module.exports = {
  load,
  save,
  profile,
  saveProfile,
  roomState,
  roomSummaries,
  createRoom,
  joinRoom,
  recordPayment,
  collectTable,
  undoRecent,
  reverseTransfer,
  closeRoom,
  formatYuan: calc.formatYuan
};
