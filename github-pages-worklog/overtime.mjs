export function offsetOvertimeMonth(month, offset) {
  const [year, number] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, number - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}

export function overtimeRows(entries, isBackgroundSlot, toMinutes, toTime) {
  const rows = [];
  const claimed = new Map();
  // Give activity blocks precedence over overlapping background slots.
  const ordered = entries.filter(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
      && entry.end && (entry.isOvertime || entry.tag === "overtime"))
    .sort((a, b) => Number(isBackgroundSlot(a)) - Number(isBackgroundSlot(b))
      || a.date.localeCompare(b.date) || String(a.start).localeCompare(String(b.start)));
  for (const entry of ordered) {
    const start = toMinutes(entry.start);
    const end = toMinutes(entry.end);
    if (!entry.start || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const ranges = claimed.get(entry.date) || [];
    let remaining = [[start, end]];
    for (const [from, to] of ranges) {
      remaining = remaining.flatMap(([low, high]) => {
        if (to <= low || from >= high) return [[low, high]];
        const parts = [];
        if (low < from) parts.push([low, from]);
        if (to < high) parts.push([to, high]);
        return parts;
      });
    }
    for (const [from, to] of remaining) {
      rows.push({ date: entry.date, location: entry.location, start: toTime(from), end: toTime(to), minutes: to - from });
      ranges.push([from, to]);
    }
    claimed.set(entry.date, ranges);
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

export function overtimeWeeks(month, rows) {
  const weeks = [];
  const day = new Date(month + "-01T00:00:00Z");
  while (day.toISOString().startsWith(month)) {
    const from = day.toISOString().slice(0, 10);
    const length = 7 - (day.getUTCDay() + 6) % 7;
    day.setUTCDate(day.getUTCDate() + length - 1);
    const last = offsetOvertimeMonth(month, 1) + "-01";
    const to = day.toISOString().slice(0, 10) < last
      ? day.toISOString().slice(0, 10)
      : new Date(Date.parse(last) - 86400000).toISOString().slice(0, 10);
    const minutes = rows.reduce((total, row) => row.date >= from && row.date <= to ? total + row.minutes : total, 0);
    weeks.push({ from, to, minutes });
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return weeks;
}

function monthlyTax(annual) {
  return (annual > 60000 ? annual * .35 - 9400 : annual * .25 - 3400) / 12;
}

export function overtimePay(minutes, rates) {
  if (!rates) return null;
  const gross = minutes / 60 * rates.overtime;
  const tax = monthlyTax(rates.taxable + gross * 12) - monthlyTax(rates.taxable);
  return { gross, tax, net: gross - tax };
}

export function overtimeLedger(month, workedByMonth, settings) {
  const previousMonth = offsetOvertimeMonth(month, -1);
  const periods = new Set([month, previousMonth]);
  for (const period of Object.keys(settings)) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period <= month) periods.add(period);
  }
  let rates = null;
  let rateMonth = "";
  let outgoing = 0;
  let previous;
  for (const period of [...periods].sort()) {
    const record = settings[period] || {};
    if (record.salary > 0) {
      const base = record.salary / (52 * 40);
      rates = {
        salary: record.salary,
        base,
        overtime: base * 1.5,
        taxable: record.salary * (1 + (record.projectPercent ?? 6) / 100) + (record.allowances || 0)
      };
      rateMonth = period;
    }

    const worked = workedByMonth.get(period) || 0;
    const incoming = outgoing;
    const leave = Math.min(incoming, record.leaveMinutes || 0);
    const available = incoming - leave;
    const approved = record.approvedMinutes ?? null;
    const used = record.useCarry === false ? 0 : Math.min(available, approved ?? 0);
    const paid = approved === null ? worked : used + Math.min(worked, approved - used);
    const excess = worked - (paid - used);
    outgoing = available - used + (record.carry === false ? 0 : excess);
    const discarded = record.carry === false ? excess : 0;
    const result = { worked, incoming, leave, approved, used, paid, excess, discarded, outgoing, rates, rateMonth, pay: overtimePay(paid, rates) };
    if (period === previousMonth) previous = result;
    if (period === month) return { ...result, previous };
  }
}
