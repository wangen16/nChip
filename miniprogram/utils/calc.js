const TABLE_ACCOUNT = "table";

function roundCents(value) {
  return Math.round(Number(value || 0));
}

function emptyNet(members) {
  return members.reduce((result, member) => {
    result[member.id] = 0;
    return result;
  }, {});
}

function isActive(transfer) {
  return transfer.status === "active";
}

function accountMemberId(account) {
  return account && account.indexOf("member:") === 0 ? account.slice(7) : "";
}

function calculateBalances(members, transfers) {
  const playerNetCents = emptyNet(members);
  let tableBalanceCents = 0;

  transfers.filter(isActive).forEach((transfer) => {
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

  const transfers = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const amountCents = Math.min(debtors[debtorIndex].amount, creditors[creditorIndex].amount);
    transfers.push({
      id: "settlement_" + transfers.length,
      fromMemberId: debtors[debtorIndex].memberId,
      toMemberId: creditors[creditorIndex].memberId,
      amountCents,
      status: "pending"
    });
    debtors[debtorIndex].amount -= amountCents;
    creditors[creditorIndex].amount -= amountCents;
    if (debtors[debtorIndex].amount === 0) debtorIndex += 1;
    if (creditors[creditorIndex].amount === 0) creditorIndex += 1;
  }
  return transfers;
}

function buildSettlement(room, members, transfers) {
  const balances = calculateBalances(members, transfers);
  return {
    roomId: room.id,
    playerNetCents: balances.playerNetCents,
    tableBalanceCents: balances.tableBalanceCents,
    minimizedTransfers: balances.tableBalanceCents === 0 ? minimizedTransfers(balances.playerNetCents) : [],
    activeTransferCount: transfers.filter(isActive).length,
    canClose: room.status === "active" && balances.tableBalanceCents === 0
  };
}

function formatYuan(amountCents) {
  const sign = amountCents < 0 ? "-" : "";
  const amount = Math.abs(roundCents(amountCents));
  return sign + (amount / 100).toFixed(2);
}

module.exports = {
  TABLE_ACCOUNT,
  accountMemberId,
  calculateBalances,
  minimizedTransfers,
  buildSettlement,
  formatYuan
};
