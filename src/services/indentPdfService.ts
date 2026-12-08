import { IIndent, IRaised } from "../models/indent.model";
import {
    amountInIndianRupeeWords,
    documentCss,
    escapeHtml,
    formatDate,
    formatInr,
    formatPct,
    kvRow,
    letterheadHtml,
    logoDataUri,
    renderPdf,
    resolveLetterheadContact,
} from "./pdf/documentTheme";

function partyBlock(party?: IRaised): string {
    const name = escapeHtml(party?.name || "");
    const contact = escapeHtml(party?.contact_no || "");
    const email = escapeHtml(party?.email || "");
    const address = escapeHtml(party?.full_address || "");
    return `
      <div class="party-name">${name}</div>
      <div class="party-meta">Contact No.: ${contact}</div>
      <div class="party-meta">E-mail: ${email}</div>
      <div class="party-address">${address}</div>
    `;
}

function taxPct(amount: number, taxable: number): number | undefined {
    if (!taxable) return undefined;
    return Math.round((amount / taxable) * 10000) / 100;
}

function buildIndentHtml(
    indent: IIndent,
    logoUri: string,
    letterhead: { email: string; phone: string }
): string {
    const products = indent.indent_product || [];
    let subtotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    const cgstRates = new Set<number>();
    const sgstRates = new Set<number>();

    const rows = products
        .map((product, index) => {
            const qty = Number(product.qty) || 0;
            const rate = Number(product.rate) || 0;
            const lineSubtotal = qty * rate;
            const cgst = Number(product.c_gst) || 0;
            const sgst = Number(product.s_gst) || 0;
            const cgstPct = taxPct(cgst, lineSubtotal);
            const sgstPct = taxPct(sgst, lineSubtotal);

            subtotal += lineSubtotal;
            cgstTotal += cgst;
            sgstTotal += sgst;
            if (cgstPct !== undefined) cgstRates.add(cgstPct);
            if (sgstPct !== undefined) sgstRates.add(sgstPct);

            return `
          <tr>
            <td class="c">${index + 1}</td>
            <td class="desc">${escapeHtml(product.item_description).replace(/\n/g, "<br/>")}</td>
            <td class="c">${escapeHtml(product.hsn_sac)}</td>
            <td class="r">${formatInr(qty)}</td>
            <td class="r">${formatInr(rate)}</td>
            <td class="r">${formatInr(cgst)}</td>
            <td class="r">${formatInr(sgst)}</td>
            <td class="r">${formatInr(lineSubtotal)}</td>
          </tr>
        `;
        })
        .join("");

    const grandTotal = subtotal + cgstTotal + sgstTotal;
    const cgstLabel =
        cgstRates.size === 1 ? `CGST (${formatPct([...cgstRates][0])}%)` : "CGST";
    const sgstLabel =
        sgstRates.size === 1 ? `SGST (${formatPct([...sgstRates][0])}%)` : "SGST";
    const notes = escapeHtml(indent.note || "").replace(/\n/g, "<br/>");

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>${documentCss}</style>
</head>
<body>
  <table class="page">
    <tr>
      <td colspan="2" class="header">
        ${letterheadHtml({
            title: "Indent",
            email: letterhead.email,
            phone: letterhead.phone,
            logoUri,
        })}
      </td>
    </tr>
    <tr>
      <td>
        <table class="kv">
          ${kvRow("Indent No.", indent.indent_no)}
          ${kvRow("Indent Date", formatDate(indent.indent_date))}
        </table>
      </td>
      <td>
        <table class="kv">
          ${kvRow("Place of Supply", indent.place_of_supply)}
          ${kvRow("Department Name", indent.department_name)}
          ${kvRow("Contact No:", indent.contact_no)}
        </table>
      </td>
    </tr>
    <tr>
      <td class="party-cell">
        <div class="band">Indent Raised To</div>
        <div class="party-body">${partyBlock(indent.indent_raised_to)}</div>
      </td>
      <td class="party-cell">
        <div class="band">Indent Raised By</div>
        <div class="party-body">${partyBlock(indent.indent_raised_by)}</div>
      </td>
    </tr>
    <tr>
      <td colspan="2" class="subject">
        <div class="label">Subject :</div>
        <div>${escapeHtml(indent.subject)}</div>
      </td>
    </tr>
    <tr>
      <td colspan="2" class="items-wrap">
        <table class="items">
          <thead>
            <tr>
              <th style="width: 36px;">S.<br/>No.</th>
              <th>Item &amp; Description</th>
              <th style="width: 72px;">HSN/SAC</th>
              <th style="width: 52px;">Qty</th>
              <th style="width: 78px;">Rate</th>
              <th style="width: 78px;">CGST</th>
              <th style="width: 78px;">SGST</th>
              <th style="width: 86px;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </td>
    </tr>
    <tr>
      <td class="footer-left">
        <div>Total In Words</div>
        <div class="words">${escapeHtml(amountInIndianRupeeWords(grandTotal))}</div>
        <div class="notes-label">Notes</div>
        <div>${notes}</div>
      </td>
      <td class="footer-right">
        <table class="totals">
          <tr><td class="lbl">Sub Total</td><td class="amt">${formatInr(subtotal)}</td></tr>
          <tr><td class="lbl">${escapeHtml(cgstLabel)}</td><td class="amt">${formatInr(cgstTotal)}</td></tr>
          <tr><td class="lbl">${escapeHtml(sgstLabel)}</td><td class="amt">${formatInr(sgstTotal)}</td></tr>
          <tr class="grand"><td class="lbl">Total</td><td class="amt">₹${formatInr(grandTotal)}</td></tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function generateIndentPdf(indent: IIndent): Promise<Buffer> {
    const logoUri = logoDataUri();
    const letterhead = await resolveLetterheadContact(indent.createdBy);
    const html = buildIndentHtml(indent, logoUri, letterhead);
    return renderPdf(html);
}
