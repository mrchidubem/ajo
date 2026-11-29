const TZ = "Africa/Lagos";

export const naira = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** The field's text as whole kobo. "10,000" is 1000000. */
export const koboFromText = (text: string) => Number(text.replace(/[^\d]/g, "")) * 100;

const plainDay = (day: string) => new Date(`${day}T12:00:00Z`);
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o });

/** Thursday, 27 November: today, on a Lagos clock */
export const todayLong = () => fmt({ weekday: "long", day: "numeric", month: "long" }).format(new Date());
/** 28 Mar */
export const dayShort = (day: string) => fmt({ day: "numeric", month: "short" }).format(plainDay(day));
/** 28 March */
export const dayLong = (day: string) => fmt({ day: "numeric", month: "long" }).format(plainDay(day));
/** 28 Mar 2027 */
export const dayFull = (day: string) => fmt({ day: "numeric", month: "short", year: "numeric" }).format(plainDay(day));
export const monthName = (day: string) => fmt({ month: "long", year: "numeric" }).format(plainDay(day));
export const dayOfMonth = (day: string) => String(plainDay(day).getUTCDate());
/** "Dec", for a date chip. */
/** "Mon", and the one-letter "M" for a calendar's heading row. */
export const weekdayShort = (day: string) => fmt({ weekday: "short" }).format(plainDay(day));
export const weekdayNarrow = (day: string) => fmt({ weekday: "narrow" }).format(plainDay(day));
export const monthShort = (day: string) => fmt({ month: "short" }).format(plainDay(day));

/** 21 Mar, 07:55, on a Lagos clock. */
/** 11:14, on a Lagos clock */
export const clock = (iso: string) => fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
/** Lagos calendar day of an instant, as 2026-11-27 */
export const lagosDay = (iso: string) =>
  fmt({ year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)).split("/").reverse().join("-");
/** Wednesday 26 November */
export const weekdayLong = (iso: string) =>
  fmt({ weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
export const moment = (iso: string) => {
  const d = new Date(iso);
  return `${fmt({ day: "numeric", month: "short" }).format(d)}, ${fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(d)}`;
};
export const monthYear = (iso: string) => fmt({ month: "short", year: "numeric" }).format(new Date(iso));

export const todayInLagos = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

/** Whole days from today to that date. Negative means it has passed. */
export const daysUntil = (day: string) =>
  Math.round((plainDay(day).getTime() - plainDay(todayInLagos()).getTime()) / 86_400_000);

export const firstName = (name: string) => name.split(" ")[0] ?? name;

/** The part of a ledger reference worth showing. */
export const shortRef = (reference: string) => (reference.split(":")[1] ?? reference).slice(0, 12);

/** Browser and system, from a user agent, in plain words. */
export function deviceName(agent: string | null) {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Chrome\//.test(agent)
      ? "Chrome"
      : /Firefox\//.test(agent)
        ? "Firefox"
        : /Safari\//.test(agent)
          ? "Safari"
          : "A browser";
  const system = /iPhone|iPad/.test(agent)
    ? "iPhone"
    : /Android/.test(agent)
      ? "Android"
      : /Windows/.test(agent)
        ? "Windows"
        : /Mac OS/.test(agent)
          ? "Mac"
          : /Linux/.test(agent)
            ? "Linux"
            : "";
  return system ? `${browser} on ${system}` : browser;
}
