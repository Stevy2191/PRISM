// The tickets on the sign-in board. All made up: the page is public.
export const COLUMNS = { number: 0, subject: 5, status: 17 };
export const WIDTHS = { number: 4, subject: 10, status: 7 };

export const FIRST_ROWS = [
  [1041, 'PRINTER', 'OPEN'], [1042, 'NEW LAPTOP', 'WAITING'], [1043, 'VPN', 'OPEN'],
  [1044, 'WI-FI', 'CLOSED'], [1045, 'EMAIL', 'OPEN'], [1046, 'PHONE', 'CLOSED'],
  [1047, 'BADGE', 'WAITING'], [1048, 'SCANNER', 'CLOSED'], [1049, 'MONITOR', 'OPEN'],
].map(([number, subject, status]) => ({ number, subject, status }));

const SUBJECTS = ['PRINTER', 'NEW LAPTOP', 'VPN', 'WI-FI', 'EMAIL', 'PHONE', 'BADGE', 'MONITOR', 'PASSWORD', 'SCANNER', 'KEYBOARD', 'NEW HIRE'];
const NEXT = { OPEN: ['WAITING', 'CLOSED'], WAITING: ['OPEN', 'CLOSED'] };
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// What a row says next: its ticket moves on, or a closed one makes room for a
// new ticket.
export function nextTicket(rows, index) {
  const row = rows[index];
  if (row.status !== 'CLOSED') return { ...row, status: pick(NEXT[row.status]) };
  const last = Math.max(...rows.map((r) => r.number));
  return {
    number: last >= 9999 ? 1000 : last + 1,
    subject: pick(SUBJECTS.filter((s) => !rows.some((r) => r.subject === s))),
    status: 'OPEN',
  };
}
