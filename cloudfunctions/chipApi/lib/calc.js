const TABLE_ACCOUNT = "table";

function roundCents(value) {
  return Math.round(Number(value || 0));
}

function accountMemberId(account) {
  return account && account.indexOf("member:") === 0 ? account.slice(7) : "";
}

function calculateBalances(members, transfers) {
  const playerNetCents = members.reduce((result, member) => {
    result[member.id] = 0;
    return result;
  }, {});
  let tableBalanceCents = 0;
  transfers.filter((item) => item.status === "active").forEach((transfer) => {
    const amount = roundCents(transfer.amountCents);
    const fromId = accountMemberId(transfer.fromAccount);
    const toId = accountMemberId(transfer.toAccount);
    if (fromId) playerNetCents[fromId] = (playerNetCents[fromId] || 0) - amount;
    if (toId) playerNetCents[toId] = (playerNetCents[toId] || 0) + amount;
    if (transfer.fromAccount === TABLE_ACCOUNT) tableBalanceCents -= amount;
    if (transfer.toAccount === TABLE_ACCOUNT) tableBalanceCents += amount;
  });
  return { playerNetCents, tableBalanceCents };
}

function applyTransferToBalances(playerNetCents, tableBalanceCents, transfer, direction) {
  const nextPlayerNetCents = { ...(playerNetCents || {}) };
  const multiplier = direction === -1 ? -1 : 1;
  const amount = roundCents(transfer.amountCents) * multiplier;
  const fromId = accountMemberId(transfer.fromAccount);
  const toId = accountMemberId(transfer.toAccount);
  let nextTableBalanceCents = roundCents(tableBalanceCents);
  if (fromId) nextPlayerNetCents[fromId] = roundCents(nextPlayerNetCents[fromId]) - amount;
  if (toId) nextPlayerNetCents[toId] = roundCents(nextPlayerNetCents[toId]) + amount;
  if (transfer.fromAccount === TABLE_ACCOUNT) nextTableBalanceCents -= amount;
  if (transfer.toAccount === TABLE_ACCOUNT) nextTableBalanceCents += amount;
  return { playerNetCents: nextPlayerNetCents, tableBalanceCents: nextTableBalanceCents };
}

function isBalanced(playerNetCents, tableBalanceCents) {
  const values = Object.keys(playerNetCents || {}).map((memberId) => roundCents(playerNetCents[memberId]));
  const tableValue = roundCents(tableBalanceCents);
  if (!values.every(Number.isSafeInteger) || !Number.isSafeInteger(tableValue)) return false;
  const playerTotal = values.reduce((total, value) => total + value, 0);
  return Number.isSafeInteger(playerTotal) && playerTotal + tableValue === 0;
}

function isValidLedgerState(playerNetCents, tableBalanceCents) {
  const tableValue = roundCents(tableBalanceCents);
  return tableValue >= 0 && isBalanced(playerNetCents, tableValue);
}

function minimizedTransfers(playerNetCents) {
  const debtors = [];
  const creditors = [];
  Object.keys(playerNetCents).forEach((memberId) => {
    const amount = roundCents(playerNetCents[memberId]);
    if (amount < 0) debtors.push({ memberId, amount: -amount });
    if (amount > 0) creditors.push({ memberId, amount });
  });
  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);
  const result = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const amountCents = Math.min(debtors[debtorIndex].amount, creditors[creditorIndex].amount);
    result.push({
      id: "settlement_" + result.length,
      fromMemberId: debtors[debtorIndex].memberId,
      toMemberId: creditors[creditorIndex].memberId,
      amountCents,
      status: "pending"
    });
    debtors[debtorIndex].amount -= amountCents;
    creditors[creditorIndex].amount -= amountCents;
    if (!debtors[debtorIndex].amount) debtorIndex += 1;
    if (!creditors[creditorIndex].amount) creditorIndex += 1;
  }
  return result;
}

function buildSettlement(room, members, transfers) {
  const balances = calculateBalances(members, transfers);
  return {
    roomId: room.id,
    playerNetCents: balances.playerNetCents,
    tableBalanceCents: balances.tableBalanceCents,
    minimizedTransfers: balances.tableBalanceCents === 0 ? minimizedTransfers(balances.playerNetCents) : [],
    activeTransferCount: transfers.filter((item) => item.status === "active").length,
    canClose: room.status === "active" && balances.tableBalanceCents === 0
  };
}

function buildSettlementFromSnapshot(room, members) {
  const playerNetCents = members.reduce((result, member) => {
    result[member.id] = roundCents(room.playerNetCents && room.playerNetCents[member.id]);
    return result;
  }, {});
  const tableBalanceCents = roundCents(room.tableBalanceCents);
  return {
    roomId: room.id,
    playerNetCents,
    tableBalanceCents,
    minimizedTransfers: tableBalanceCents === 0 ? minimizedTransfers(playerNetCents) : [],
    activeTransferCount: Math.max(0, roundCents(room.activeTransferCount)),
    canClose: room.status === "active" && tableBalanceCents === 0
  };
}

module.exports = {
  TABLE_ACCOUNT,
  accountMemberId,
  calculateBalances,
  applyTransferToBalances,
  isBalanced,
  isValidLedgerState,
  minimizedTransfers,
  buildSettlement,
  buildSettlementFromSnapshot
};
