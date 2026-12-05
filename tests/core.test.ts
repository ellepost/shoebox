import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeHandle, roleFor } from "../agent/lib/roles.ts";
import { verify } from "../agent/lib/verify.ts";
import { seedState } from "../agent/lib/store.ts";
import { renderQuerySheet } from "../agent/lib/report.ts";

const s = seedState();
const item = (id: string) => s.items.find((i) => i.id === id)!;
const base = { issuer: null, account_last4: null, period_start: null, period_end: null, document_date: null, tax_year_end: null, notes: null, legibility_confidence: 0.95 };

test("handles normalize across formats", () => {
  assert.equal(normalizeHandle("(555) 010-0199"), "+15550100199");
  assert.equal(normalizeHandle("+1 555-010-0199"), "+15550100199");
  assert.equal(normalizeHandle("tel:15550100199"), "+15550100199");
  assert.equal(normalizeHandle("Sam@Example.com"), "sam@example.com");
});

test("roles come only from env handles", () => {
  process.env.CLIENT_HANDLE = "+15550100199";
  process.env.ACCOUNTANT_HANDLE = "accountant@example.com";
  assert.equal(roleFor("555-010-0199"), "client");
  assert.equal(roleFor("ACCOUNTANT@example.com"), "accountant");
  assert.equal(roleFor("+15550100100"), "unknown");
  assert.equal(roleFor(null), "unknown");
});

test("bank statement $340 short is a mismatch", () => {
  const v = verify(item("bank-oct"), { ...base, document_type: "bank_statement", account_last4: "4417", period_end: "2026-10-31", totals: { closing_balance: 47875.32 } });
  assert.equal(v.result, "mismatch");
  if (v.result === "mismatch") assert.equal(v.difference, -340);
});

test("equipment invoice passes on pre-tax amount", () => {
  const v = verify(item("equip-invoice"), { ...base, document_type: "invoice", document_date: "2026-06-14", totals: { subtotal: 4200, tax: 210, total: 4410 } });
  assert.equal(v.result, "pass");
});

test("blurry photo is unreadable", () => {
  assert.equal(verify(item("bank-oct"), { ...base, document_type: "unreadable", legibility_confidence: 0.2, totals: {} }).result, "unreadable");
});

test("2024 NOA is wrong period", () => {
  const v = verify(item("cra-noa-2025"), { ...base, document_type: "notice_of_assessment", tax_year_end: "2024-10-31", totals: {} });
  assert.equal(v.result, "wrong_period");
});

test("payroll and GST match the books", () => {
  assert.equal(verify(item("payroll"), { ...base, document_type: "payroll_summary", totals: { total: 186450 } }).result, "pass");
  assert.equal(verify(item("gst-return"), { ...base, document_type: "gst_hst_return", totals: { total: 7834.5 } }).result, "pass");
});

test("wrong document type is caught", () => {
  assert.equal(verify(item("payroll"), { ...base, document_type: "bank_statement", totals: { total: 1 } }).result, "wrong_document");
});

test("query sheet has a row per item", () => {
  assert.equal(renderQuerySheet(s).trim().split("\n").length, s.items.length + 1);
});

test("resolveAttachmentRef maps a filename back to the Keiki attachment id", async () => {
  const { resolveAttachmentRef } = await import("../agent/lib/keiki.ts");
  const ctx = {
    messages: [
      { role: "user", content: "hi" },
      { role: "assistant", content: "send it" },
      { role: "user", content: [{ type: "text", text: "[Attachment: bank-statement-oct-2026.pdf; attachment_id=att_AbC-12_x; mime=application/pdf; size=9: A bank statement.]" }] },
    ],
  };
  assert.equal(resolveAttachmentRef(ctx, "bank-statement-oct-2026.pdf"), "att_AbC-12_x");
  assert.equal(resolveAttachmentRef(ctx, "statement.pdf"), "att_AbC-12_x");
  assert.equal(resolveAttachmentRef(ctx, "att_zzz"), "att_zzz");
});

test("resolveAttachmentRef reads attachment notes in any field order", async () => {
  const { resolveAttachmentRef } = await import("../agent/lib/keiki.ts");
  const ctx = {
    messages: [
      { role: "user", content: "[Message; message_id=m1]\n[Attachment: bank-statement-oct-2026.pdf; mime=application/pdf; size=9; attachment_id=att_Q9z]" },
    ],
  };
  assert.equal(resolveAttachmentRef(ctx, "bank-statement-oct-2026.pdf"), "att_Q9z");
  assert.equal(resolveAttachmentRef({ messages: [{ role: "user", content: "see att_Bare123 please" }] }, "x.pdf"), "att_Bare123");
  assert.equal(resolveAttachmentRef({ messages: [] }, "x.pdf"), "x.pdf");
});

test("pickAttachment matches the turn's attachment list by exact name, then prefix, then latest", async () => {
  const { pickAttachment } = await import("../agent/lib/keiki.ts");
  const list = [
    { id: "att_one", filename: "bank-statement-oct-2026.pdf" },
    { id: "att_two", filename: "bank-statement-oct-2026.pdf.pdf" },
    { id: "att_three", filename: null },
  ];
  assert.equal(pickAttachment(list, "bank-statement-oct-2026.pdf")?.id, "att_one");
  assert.equal(pickAttachment(list, "bank-statement-oct")?.id, "att_one");
  assert.equal(pickAttachment(list, "photo.jpg")?.id, "att_three");
  assert.equal(pickAttachment([], "x.pdf"), undefined);
});

test("currentTurnAttachment prefers the current turn's upload, including att_-prefixed filenames", async () => {
  const { currentTurnAttachment } = await import("../agent/lib/keiki.ts");
  const list = [
    { id: "att_new1", filename: "bank-statement-oct-2026.pdf" },
    { id: "att_new2", filename: "att_payroll.pdf" },
  ];
  assert.equal(currentTurnAttachment(list, "bank-statement-oct-2026.pdf")?.id, "att_new1");
  assert.equal(currentTurnAttachment(list, "att_payroll.pdf")?.id, "att_new2");
  assert.equal(currentTurnAttachment(list, "att_new1")?.id, "att_new1");
  assert.equal(currentTurnAttachment(list, "att_old"), undefined);
  assert.equal(currentTurnAttachment(list, "scan.jpg")?.id, "att_new2");
  assert.equal(currentTurnAttachment([], "bank.pdf"), undefined);
  assert.equal(currentTurnAttachment([...list, { id: "att_new3", filename: "bank-statement-oct-2026.pdf" }], "bank-statement-oct-2026.pdf")?.id, "att_new3");
});

test("replyDeduper drops an exact repeat in one response and collapses a doubled message", async () => {
  const { replyDeduper } = await import("../agent/lib/reply.ts");
  const reply = "Got it, thanks. I've passed it to your accountant.";
  const keep = replyDeduper();
  assert.equal(keep(`${reply}\n\n${reply}`), reply);
  assert.equal(replyDeduper()(`${reply}\n${reply}`), reply);
  assert.equal(replyDeduper()("Line one\nLine two\n\nLine one\nLine two"), "Line one\nLine two");
  assert.equal(keep(` ${reply}\n`), null);
  assert.equal(keep("I'll check whether your statement matches."), "I'll check whether your statement matches.");
  assert.equal(keep("Your statement matches."), "Your statement matches.");
  assert.equal(keep("Hi!\n\nWhat's next?"), "Hi!\n\nWhat's next?");
});

test("replyDeduper drops an exact repeat of text already sent earlier in the same turn", async () => {
  const { replyDeduper, sentThisTurn } = await import("../agent/lib/reply.ts");
  const msg = "D1 is approved and Sam has been notified.";
  const prompt = [
    { role: "user", content: [{ type: "text", text: "earlier" }] },
    { role: "assistant", content: [{ type: "text", text: "Old reply from a previous turn." }] },
    { role: "user", content: [{ type: "text", text: "approve" }] },
    { role: "assistant", content: [{ type: "text", text: msg }, { type: "tool-call", toolName: "log_event" }] },
    { role: "tool", content: [{ type: "tool-result" }] },
  ];
  assert.deepEqual(sentThisTurn(prompt), [msg]);
  const keep = replyDeduper(sentThisTurn(prompt));
  assert.equal(keep(` ${msg}\n`), null);
  assert.equal(keep("Old reply from a previous turn."), "Old reply from a previous turn.");
  assert.equal(keep("D1 is approved."), "D1 is approved.");
});

