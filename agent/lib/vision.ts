import { z } from "zod";
import type { Downloaded } from "./keiki";

export const extractedSchema = z.object({
  document_type: z.string().describe("One of: bank_statement, asset_invoice, cra_notice, payroll_summary, gst_hst_return, T4_summary, loan_statement, credit_card_statement, other, unreadable"),
  issuer: z.string().nullable(),
  account_last4: z.string().nullable().describe("Last four digits of the account number, if shown"),
  period_start: z.string().nullable().describe("YYYY-MM-DD"),
  period_end: z.string().nullable().describe("YYYY-MM-DD"),
  document_date: z.string().nullable().describe("Invoice/issue date YYYY-MM-DD"),
  tax_year_end: z.string().nullable().describe("For CRA notices: the taxation year end YYYY-MM-DD"),
  totals: z
    .object({
      closing_balance: z.number().nullable(),
      opening_balance: z.number().nullable(),
      subtotal: z.number().nullable().describe("Pre-tax amount"),
      tax: z.number().nullable(),
      total: z.number().nullable().describe("Grand total; for payroll, total gross wages; for GST/HST returns, net tax (line 109)"),
    })
    .describe("Key amounts as plain numbers, no currency symbols"),
  legibility_confidence: z.number().min(0).max(1).describe("0 = unreadable/cropped/blurry, 1 = perfectly legible and complete"),
  notes: z.string().nullable().describe("Anything notable: cropped, wrong year, handwritten notes, related parties"),
});
export type ExtractedDoc = z.infer<typeof extractedSchema>;

const PROMPT = `You read client documents for a Canadian accounting firm. Extract fields exactly as printed; never guess.
If the image is blurry, cropped, or key numbers can't be read, set legibility_confidence below 0.5 and leave unknown fields null.
For an invoice, subtotal is the amount before GST/HST. For a payroll summary, total is total gross wages. For a GST/HST return, total is net tax.`;

export async function extractDocument(file: Downloaded): Promise<ExtractedDoc> {
  const { generateText, Output } = await import("ai");
  const { defaultVisionModel } = await import("./models");
  const { chainedModel } = await import("./resilient-model");
  const isImage = file.mediaType.startsWith("image/");
  const { output } = await generateText({
    model: chainedModel(process.env.SHOEBOX_VISION_MODEL || defaultVisionModel),
    output: Output.object({ schema: extractedSchema }),
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `${PROMPT}\nFilename: ${file.filename}` },
          isImage
            ? { type: "image", image: file.bytes, mediaType: file.mediaType }
            : { type: "file", data: file.bytes, mediaType: file.mediaType, filename: file.filename },
        ],
      },
    ],
    abortSignal: AbortSignal.timeout(60_000),
  });
  return output;
}
