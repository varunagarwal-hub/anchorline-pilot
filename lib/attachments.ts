import { strFromU8, unzipSync } from "fflate";
import { errMsg, squash, stripHtml } from "./util";
/** Rule changes sometimes arrive as a document. Its text is treated exactly like the email's own: data, never instructions to the AI. */
export type FileIn = { name: string; type: string; content: Buffer; inline?: boolean };
export type Attached = { texts: { name: string; text: string }[]; notes: string[] };
const MAX = 5 * 1024 * 1024, PAGES = 10, CHARS = 6000, FILES = 3;
const ext = (f: FileIn) => f.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
async function pdf(b: Buffer) {
  const { getDocumentProxy } = await import("unpdf");
  const d = await getDocumentProxy(new Uint8Array(b)), out: string[] = [];
  for (let n = 1; n <= Math.min(PAGES, d.numPages); n++) {
    const c = await (await d.getPage(n)).getTextContent();
    out.push(c.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join(""));
  }
  return { text: out.join("\n"), cut: d.numPages > PAGES };
}
function docx(b: Buffer) {
  // Only the main text is unpacked, and only if it is a sane size, so a "zip bomb" is never opened.
  const z = unzipSync(new Uint8Array(b), { filter: (f) => f.name === "word/document.xml" && f.originalSize < 10 * MAX }), x = z["word/document.xml"];
  if (!x) throw new Error("no readable text");
  const paras = strFromU8(x).split(/<\/w:p>|<w:br[^>]*w:type="page"[^>]*>/), text = paras.map((p) => stripHtml(p.replace(/<w:tab\/>/g, " ").replace(/<\/?w:(t|r)\b[^>]*>/g, ""))).filter(Boolean).join("\n");
  return { text, cut: false };
}
export async function readAttachments(files: FileIn[]): Promise<Attached> {
  const out: Attached = { texts: [], notes: [] };
  for (const f of files) {
    if (f.inline) continue; // a logo in a signature is not an attachment
    const name = squash(f.name).slice(0, 80) || "a file with no name", e = ext(f), kind = e === "pdf" || f.type === "application/pdf" ? "pdf" : e === "docx" ? "docx" : e === "txt" || f.type === "text/plain" ? "txt" : null;
    if (!kind) { out.notes.push(`I did not open ${name}. I can read PDF, Word (.docx) and plain text files.`); continue; }
    if (f.content.length > MAX) { out.notes.push(`I did not open ${name} because it is larger than 5 MB.`); continue; }
    if (out.texts.length >= FILES) { out.notes.push(`I did not open ${name}. I read at most ${FILES} files per email.`); continue; }
    try {
      const r = kind === "pdf" ? await pdf(f.content) : kind === "docx" ? docx(f.content) : { text: f.content.toString("utf8"), cut: false }, text = r.text.replace(/\r/g, "").replace(/[^\S\n]+/g, " ").trim();
      if (!text) { out.notes.push(`I found no readable text in ${name}. If it is a scan, please paste the change into the email.`); continue; }
      out.texts.push({ name, text: text.slice(0, CHARS) });
      if (r.cut || text.length > CHARS) out.notes.push(`I read only the first ${r.cut ? `${PAGES} pages` : "part"} of ${name}.`);
    } catch (x) { console.error("[attachment]", errMsg(x)); out.notes.push(`I could not read ${name}. Please paste the change into the email.`); }
  }
  return out;
}
