/** Adds cycles to a YYYY-MM-DD date. A month end stays a month end: 31 Jan plus a month is 28 Feb. */
export function addPeriod(date: string, frequency: string, n = 1) {
  const d = new Date(`${date}T00:00:00Z`);
  if (frequency === "weekly") {
    d.setUTCDate(d.getUTCDate() + 7 * n);
  } else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}

/** Today as a plain date, in Lagos: due dates and reminders follow the members' own calendar. */
export const todayInLagos = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
