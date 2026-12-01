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
      || Number(!!a.workbookShift) - Number(!!b.workbookShift)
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

export function parseWorkbookShifts(shifts) {
  if (!Array.isArray(shifts) || shifts.length > 3000) throw new Error("Invalid workbook shifts.");
  const rows = new Map();
  for (const shift of shifts) {
    const { date, start, end, location } = shift || {};
    const validTime = value => typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date ||
        !validTime(start) || (!validTime(end) && end !== "24:00") || start >= end ||
        !["home", "work"].includes(location)) throw new Error("Invalid workbook shift.");
    rows.set([date, start, end, location].join("|"), { date, start, end, location });
  }
  return [...rows.values()];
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

export const TAX_PROFILES = {
  single: "Single",
  married: "Married",
  parent: "Parent",
  parent1: "Parent · one child",
  parent2: "Parent · two or more children",
  married1: "Married · one child",
  married2: "Married · two or more children",
  custom: "Custom"
};

export function presetTaxBands(month, profile = "single") {
  const year = Number(month.slice(0, 4));
  const limits = {
    single: [12000, 16000],
    married: [15000, 23000],
    parent: [13000, 17500],
    parent1: year >= 2027 ? [16000, 24500] : [14500, 21000],
    parent2: year >= 2027 ? [24000, 33500] : [18500, 25500],
    married1: year >= 2027 ? [20000, 30000] : [17500, 26500],
    married2: year >= 2027 ? [30000, 41000] : [22500, 32000]
  };
  const baseProfile = { parent1: "parent", parent2: "parent", married1: "married", married2: "married" };
  if (year < 2026) profile = baseProfile[profile] || profile;
  return { limits: [...(limits[profile] || limits.single), 60000], percentages: [0, 15, 25, 35] };
}

export function overtimeDefaults(month, settings) {
  const result = { salary: null, allowances: 0, projectPercent: 6, taxProfile: "single", rateMonth: "" };
  let customBands;
  for (const period of Object.keys(settings).sort()) {
    if (period > month) break;
    const record = settings[period];
    if (record.salary > 0) {
      result.salary = record.salary;
      result.rateMonth = period;
    }
    if (record.allowances != null) result.allowances = record.allowances;
    if (record.projectPercent != null) result.projectPercent = record.projectPercent;
    if (Object.hasOwn(TAX_PROFILES, record.taxProfile)) {
      result.taxProfile = record.taxProfile;
      customBands = record.taxBands;
    }
  }
  result.taxBands = result.taxProfile === "custom" && customBands ? customBands : presetTaxBands(month, result.taxProfile);
  return result;
}

export function annualIncomeTax(annual, bands) {
  return bands.percentages.reduce((tax, rate, index) => {
    const lower = bands.limits[index - 1] ?? 0;
    const upper = bands.limits[index] ?? Infinity;
    return tax + Math.max(0, Math.min(annual, upper) - lower) * rate / 100;
  }, 0);
}

export function overtimePay(minutes, rates) {
  if (!rates) return null;
  const gross = minutes / 60 * rates.overtime;
  const bands = rates.taxBands;
  const tax = (annualIncomeTax(rates.taxable + gross * 12, bands) - annualIncomeTax(rates.taxable, bands)) / 12;
  return { gross, tax, net: gross - tax };
}

export function overtimeLedger(month, workedByMonth, settings) {
  const previousMonth = offsetOvertimeMonth(month, -1);
  const periods = new Set([month, previousMonth]);
  for (const period of Object.keys(settings)) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period <= month) periods.add(period);
  }
  let outgoing = 0;
  let previous;
  for (const period of [...periods].sort()) {
    const record = settings[period] || {};
    let rates = null;
    const defaults = overtimeDefaults(period, settings);
    if (defaults.salary > 0) {
      const base = defaults.salary / (52 * 40);
      rates = {
        salary: defaults.salary,
        base,
        overtime: base * 1.5,
        taxable: defaults.salary * (1 + defaults.projectPercent / 100) + defaults.allowances,
        taxBands: defaults.taxBands
      };
    }

    const worked = workedByMonth.get(period) || 0;
    const incoming = record.openingMinutes ?? outgoing;
    const leave = Math.min(incoming, record.leaveMinutes || 0);
    const available = incoming - leave;
    const approved = record.approvedMinutes ?? null;
    const used = record.useCarry === false ? 0 : Math.min(available, approved ?? 0);
    const paid = approved === null ? worked : used + Math.min(worked, approved - used);
    const excess = worked - (paid - used);
    outgoing = available - used + (record.carry === false ? 0 : excess);
    const discarded = record.carry === false ? excess : 0;
    const result = { worked, incoming, leave, approved, used, paid, excess, discarded, outgoing, rates, rateMonth: defaults.rateMonth, taxProfile: defaults.taxProfile, pay: overtimePay(paid, rates) };
    if (period === previousMonth) previous = result;
    if (period === month) return { ...result, previous };
  }
}
