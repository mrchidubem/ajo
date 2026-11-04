import type { SegState } from "./ui";

// Example data for the design only. Nothing here is real.
export const me = { name: "Efe Okon", email: "efe@example.ng" };
export const members = [
  { name: "Ada Obi", turn: 1, status: "Paid", when: "14 Mar, 09:12", received: "28 Jan" },
  { name: "Bola Ade", turn: 2, status: "Paid", when: "15 Mar, 18:40", received: "28 Feb" },
  { name: "Chi Eze", turn: 3, status: "Paid", when: "15 Mar, 20:03", received: "" },
  { name: "Dayo Musa", turn: 4, status: "Paid", when: "21 Mar, 07:55", received: "" },
  { name: "Efe Okon", turn: 5, status: "Due", when: "", received: "" },
];
export const ringNow: SegState[] = ["paid", "paid", "receiver", "paid", "due"];
export const circles = [
  { id: "office", name: "Office circle", amount: 1_000_000, freq: "Monthly", size: 5, cycle: 3, paid: 4, receiver: "Chi Eze", due: "28 Mar", state: "You owe", tone: "hot" as const, hot: 4 },
  { id: "family", name: "Okon family thrift", amount: 2_500_000, freq: "Weekly", size: 8, cycle: 6, paid: 8, receiver: "Sade Okon", due: "22 Mar", state: "You paid", tone: "good" as const, hot: -1 },
  { id: "forming", name: "Lekki traders", amount: 5_000_000, freq: "Monthly", size: 10, cycle: 0, paid: 0, receiver: "", due: "Starts 1 Apr", state: "Forming", tone: "none" as const, hot: -1 },
  { id: "done", name: "UNN alumni 2019", amount: 1_500_000, freq: "Monthly", size: 6, cycle: 6, paid: 6, receiver: "", due: "Ended 28 Dec", state: "Finished", tone: "none" as const, hot: -1 },
];
export const statement = [
  { date: "21 Mar, 07:55", memo: "Dayo Musa paid cycle 3", ref: "ajo_8f2c41", amt: 1_000_000, bal: 4_000_000 },
  { date: "15 Mar, 20:03", memo: "Chi Eze paid cycle 3", ref: "ajo_71ab09", amt: 1_000_000, bal: 3_000_000 },
  { date: "15 Mar, 18:40", memo: "Bola Ade paid cycle 3", ref: "ajo_5d90ce", amt: 1_000_000, bal: 2_000_000 },
  { date: "14 Mar, 09:12", memo: "Ada Obi paid cycle 3", ref: "ajo_2be7f3", amt: 1_000_000, bal: 1_000_000 },
  { date: "28 Feb, 06:01", memo: "Paid Bola Ade, cycle 2", ref: "pay_c2a1d0", amt: -5_000_000, bal: 0 },
  { date: "26 Feb, 11:27", memo: "Efe Okon paid cycle 2", ref: "ajo_90e3b7", amt: 1_000_000, bal: 5_000_000 },
  { date: "19 Feb, 16:02", memo: "Dayo Musa paid cycle 2", ref: "ajo_16c4aa", amt: 1_000_000, bal: 4_000_000 },
];
export const payments = [
  { date: "26 Feb", circle: "Office circle", what: "Cycle 2 contribution", amt: 1_000_000, status: "Paid", ref: "ajo_90e3b7" },
  { date: "22 Mar", circle: "Okon family thrift", what: "Cycle 6 contribution", amt: 2_500_000, status: "Paid", ref: "ajo_44fa21" },
  { date: "15 Mar", circle: "Okon family thrift", what: "Cycle 5 contribution", amt: 2_500_000, status: "Paid", ref: "ajo_0b77e2" },
  { date: "28 Jan", circle: "Office circle", what: "Cycle 1 contribution", amt: 1_000_000, status: "Paid", ref: "ajo_d3c8e6" },
  { date: "08 Jan", circle: "UNN alumni 2019", what: "You received the pot", amt: 9_000_000, status: "Received", ref: "pay_a19f70" },
];
export const activity = [
  { icon: "alert", tone: "hot", title: "Your ₦10,000 to Office circle is due in 3 days", time: "Today, 08:00", action: "Pay now" },
  { icon: "check", tone: "good", title: "Dayo Musa paid cycle 3 of Office circle", time: "21 Mar, 07:55" },
  { icon: "check", tone: "good", title: "Your receipt for ₦25,000 to Okon family thrift is ready", time: "22 Mar, 10:14" },
  { icon: "ring", tone: "none", title: "Sade Okon received ₦200,000 from Okon family thrift", time: "22 Mar, 06:00" },
  { icon: "plus", tone: "none", title: "Ngozi Bello joined Lekki traders", time: "19 Mar, 14:31" },
  { icon: "check", tone: "good", title: "The books balanced overnight, with nothing to review", time: "19 Mar, 02:00" },
];
export const audit = [
  { at: "21 Mar 07:55:12", actor: "system", action: "payment.confirmed", target: "ajo_8f2c41", detail: "₦10,000 verified with Paystack" },
  { at: "21 Mar 07:55:10", actor: "paystack", action: "webhook.received", target: "charge.success", detail: "Signature valid" },
  { at: "20 Mar 12:02:44", actor: "system", action: "webhook.duplicate", target: "charge.success", detail: "Ignored, already applied" },
  { at: "19 Mar 02:00:00", actor: "system", action: "books.reconciled", target: "all circles", detail: "0 problems" },
  { at: "18 Mar 16:20:01", actor: "Efe Okon", action: "session.signed_in", target: "Chrome, Lagos", detail: "Two-step passed" },
  { at: "28 Feb 06:01:07", actor: "system", action: "payout.sent", target: "cycle 2, Office circle", detail: "₦50,000, attempt 1" },
];
