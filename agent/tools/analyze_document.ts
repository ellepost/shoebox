import { defineTool } from "eve/tools";
import { z } from "zod";
import { requireRole } from "../lib/guard";
import { AttachmentError, downloadAttachment, resolveAttachment } from "../lib/keiki";
import { mutate, addEvent } from "../lib/store";
import { extractDocument } from "../lib/vision";

export default defineTool({
  description:
    "Download a client attachment immediately and read it with a vision model. Pass the attachment_id from the '[Attachment: ...; attachment_id=...]' note (or a signed URL). Returns document type, issuer, account last 4, period, key totals and legibility confidence. Call this as soon as an attachment arrives.",
  inputSchema: z.object({
    attachment_url: z.string().min(1).describe("Keiki attachment_id (att_...) or signed attachment URL"),
  }),
  async execute(input, ctx) {
    const attachment_url = await resolveAttachment(ctx, input.attachment_url);
    console.log(`[shoebox] analyze_document ref=${input.attachment_url} resolved=${attachment_url}`);
    requireRole(ctx, ["client", "accountant"]);
    if (!/^(att_|https?:\/\/|demo\/|file:)/.test(attachment_url)) {
      return { ok: false, error: "no_attachment", next: "No file came with this message (that reference isn't an attachment). Don't escalate or log a failure; just reply to the text." };
    }
    let file;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        file = await downloadAttachment(ctx, attachment_url);
        break;
      } catch (e) {
        if (e instanceof AttachmentError && e.code === "expired") {
          await mutate((s) => addEvent(s, "system", "attachment_expired", /^https?:\/\//.test(attachment_url) ? "signed link" : attachment_url));
          return { ok: false, error: "expired", next: "Ask the client to resend the file; the download link expired." };
        }
        if (attempt === 2) {
          await mutate((s) => addEvent(s, "system", "download_failed", String(e)));
          return { ok: false, error: "download_failed", next: "Tell the client you couldn't open it, ask them to resend, and flag it for the accountant." };
        }
      }
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const extracted = await extractDocument(file!);
        await mutate((s) => addEvent(s, "agent", "analyzed", `${file!.filename}: ${extracted.document_type}, legibility ${extracted.legibility_confidence}`));
        return { ok: true, filename: file!.filename, extracted };
      } catch (e) {
        if (attempt === 2) {
          await mutate((s) => addEvent(s, "system", "model_failed", String(e).slice(0, 200)));
          return { ok: false, error: "model_failed", next: "Tell the client the file arrived but couldn't be read automatically and that it's been flagged for the accountant; call request_accountant_decision." };
        }
      }
    }
    return { ok: false, error: "model_failed" };
  },
});
