/** ₦10,000 from 1000000 kobo. */
export const naira = (minor: number) =>
  `₦${(minor / 100).toLocaleString("en-NG", { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
