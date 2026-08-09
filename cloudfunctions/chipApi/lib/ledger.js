function roomStateVersion(room) {
  const value = Math.floor(Number(room && room.stateVersion));
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function nextRoomState(room) {
  const stateVersion = roomStateVersion(room) + 1;
  const currentSequence = Math.max(0, Math.floor(Number(room && room.nextTransferSequence) || 0));
  return {
    stateVersion,
    sequence: currentSequence + 1
  };
}

function encodeCursor(transfer, useSequence) {
  if (!transfer) return "";
  const value = useSequence
    ? { mode: "sequence", sequence: Number(transfer.sequence) }
    : { mode: "legacy", createdAt: String(transfer.createdAt || ""), id: String(transfer.id || transfer._id || "") };
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), "base64").toString("utf8"));
    if (parsed.mode === "sequence" && Number.isFinite(Number(parsed.sequence))) {
      return { mode: "sequence", sequence: Number(parsed.sequence) };
    }
    if (parsed.mode === "legacy" && parsed.createdAt && parsed.id) {
      return { mode: "legacy", createdAt: String(parsed.createdAt), id: String(parsed.id) };
    }
  } catch (error) {
    return { mode: "legacy-time", createdAt: String(value) };
  }
  return null;
}

function snapshotsEqual(room, settlement, memberIds) {
  const ids = memberIds || Object.keys(settlement.playerNetCents || {});
  if (Math.round(Number(room.tableBalanceCents || 0)) !== Math.round(Number(settlement.tableBalanceCents || 0))) return false;
  if (Math.round(Number(room.activeTransferCount || 0)) !== Math.round(Number(settlement.activeTransferCount || 0))) return false;
  return ids.every((id) => Math.round(Number(room.playerNetCents && room.playerNetCents[id] || 0))
    === Math.round(Number(settlement.playerNetCents && settlement.playerNetCents[id] || 0)));
}

module.exports = {
  roomStateVersion,
  nextRoomState,
  encodeCursor,
  decodeCursor,
  snapshotsEqual
};
