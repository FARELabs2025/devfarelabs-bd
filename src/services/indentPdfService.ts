import { IIndent, IRaised } from "../models/indent.model";
import userDetails from "../models/userDetails.model";
import {
    FARELABS_ADDRESS,
    FARELABS_GSTIN,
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

const indentPrintCss = `
    .page > thead { display: table-header-group; }
    .page > thead > tr > td { border: 1px solid #8f8f8f; vertical-align: top; }
    .page > tbody > tr.keep,
    .page > tbody > tr.keep > td { break-inside: avoid; page-break-inside: avoid; }
    .page > tbody > tr.flow,
    .page > tbody > tr.flow > td { break-inside: auto; page-break-inside: auto; }
    .items thead { display: table-header-group; }
    .items tbody tr { break-inside: avoid; page-break-inside: avoid; }
    .footer-right { padding: 10px 12px; }
    .totals { padding: 0; width: 100%; }
`;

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
  <style>${documentCss}
    ${indentPrintCss}
  </style>
</head>
<body>
  <table class="page">
    <thead>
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
    </thead>
    <tbody>
    <tr class="keep">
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
    <tr class="keep">
      <td class="party-cell">
        <div class="band">Indent Raised To</div>
        <div class="party-body">${partyBlock(indent.indent_raised_to)}</div>
      </td>
      <td class="party-cell">
        <div class="band">Indent Raised By</div>
        <div class="party-body">${partyBlock(indent.indent_raised_by)}</div>
      </td>
    </tr>
    <tr class="keep">
      <td colspan="2" class="subject">
        <div class="label">Subject :</div>
        <div>${escapeHtml(indent.subject)}</div>
      </td>
    </tr>
    <tr class="flow">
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
    <tr class="keep">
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
    </tbody>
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

const INDENT_TERMS = [
    "Payment Terms-25% payment shall be done advance along with PO,",
    "25% against PI on readiness of the equipment prior to dispatch",
    "Remaining 25% payment to be done through 15 days PDC and balance",
    "25% payment to be done through 45 PDC.",
].join("<br/>");

export interface OutOfScopeIndentPdfLine {
    sampleName: string;
    parameterName: string;
    qty: number;
    rate: number;
    gstPercent: number;
}

export interface OutOfScopeIndentPdfInput {
    indentNo: string;
    indentDate?: Date;
    placeOfSupply: string;
    contactNo: string;
    companyName: string;
    address: string;
    gstNumber: string;
    subject: string;
    bankAccount: string;
    ifsc: string;
    branchName: string;
    createdBy?: string;
    lines: OutOfScopeIndentPdfLine[];
}

function formatBDTeamLabel(userName?: string): string {
    if (!userName) return "";
    const trimmed = userName.trim();
    if (!trimmed) return "";
    const lower = trimmed.toLowerCase();
    if (lower.startsWith("bd team")) {
        return `BD Team ${trimmed.slice(7).trim()}`;
    }
    const digitsMatch = trimmed.match(/(\d+)/);
    if (digitsMatch) {
        return `BD Team ${digitsMatch[0].padStart(2, "0")}`;
    }
    return `BD Team ${trimmed}`;
}

async function resolveIndentCreator(createdBy?: string): Promise<{ teamLabel: string; fullName: string }> {
    if (!createdBy) return { teamLabel: "", fullName: "" };
    const creator = await userDetails
        .findOne({ _id: createdBy, isActive: true, safeDelete: false })
        .select("userName fullName");
    return {
        teamLabel: formatBDTeamLabel(creator?.userName),
        fullName: String(creator?.fullName || "").trim(),
    };
}

function buildOutOfScopeIndentHtml(
    order: OutOfScopeIndentPdfInput,
    logoUri: string,
    raisedBy: { email: string; phone: string; teamLabel: string; fullName: string }
): string {
    let subtotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    const gstRates = new Set<number>();

    const rows = order.lines.map((line, index) => {
        const qty = Number(line.qty) || 0;
        const rate = Number(line.rate) || 0;
        const gstPercent = Number(line.gstPercent) || 0;
        const taxable = Math.round(qty * rate * 100) / 100;
        const lineTotal = Math.round(qty * rate * (1 + gstPercent / 100) * 100) / 100;
        const tax = Math.round((lineTotal - taxable) * 100) / 100;
        const cgst = Math.round((tax / 2) * 100) / 100;
        const sgst = Math.round((tax - cgst) * 100) / 100;
        subtotal += taxable;
        cgstTotal += cgst;
        sgstTotal += sgst;
        if (gstPercent > 0) gstRates.add(gstPercent / 2);
        const description = `Sample: ${line.sampleName}<br/>Parameter: ${line.parameterName}`;
        return `
          <tr>
            <td class="c">${index + 1}</td>
            <td class="desc">${description.split("<br/>").map((part) => escapeHtml(part)).join("<br/>")}</td>
            <td class="c"></td>
            <td class="r">${formatInr(qty)}</td>
            <td class="r">${formatInr(rate)}</td>
            <td class="r">${formatInr(cgst)}</td>
            <td class="r">${formatInr(sgst)}</td>
            <td class="r">${formatInr(taxable)}</td>
          </tr>
        `;
    }).join("");

    const grandTotal = subtotal + cgstTotal + sgstTotal;
    const halfLabel = gstRates.size === 1 ? ` (${formatPct(Array.from(gstRates)[0] || 0)}%)` : "";
    const notes = [
        order.bankAccount ? `Bank A/C: ${order.bankAccount}` : "",
        order.ifsc ? `Bank IFSC: ${order.ifsc}` : "",
        order.branchName ? `Branch: ${order.branchName}` : "",
    ].filter(Boolean).join("<br/>");
    const raisedByAddress = FARELABS_ADDRESS.map(escapeHtml).join("<br/>");

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>${documentCss}
    .subject-label { margin-bottom: 6px; font-weight: 700; }
    .bank-label { margin-bottom: 4px; font-weight: 700; }
    .footer-right { width: 50%; }
    .totals { width: auto; padding: 10px 12px; }
    .totals .lbl { width: 108px; text-align: left; padding-right: 16px; white-space: nowrap; }
    .totals .amt { width: 92px; text-align: right; white-space: nowrap; }
    ${indentPrintCss}
  </style>
</head>
<body>
  <table class="page">
    <thead>
      <tr>
        <td colspan="2" class="header">
          ${letterheadHtml({
              title: "Indent",
              email: raisedBy.email,
              phone: raisedBy.phone,
              logoUri,
          })}
        </td>
      </tr>
    </thead>
    <tbody>
    <tr class="keep">
      <td>
        <table class="kv">
          ${kvRow("Indent No.", order.indentNo)}
          ${kvRow("Indent Date", formatDate(order.indentDate))}
        </table>
      </td>
      <td>
        <table class="kv">
          ${kvRow("Place of Supply", order.placeOfSupply)}
          ${kvRow("Department Name", raisedBy.teamLabel)}
          ${kvRow("Contact No:", order.contactNo)}
        </table>
      </td>
    </tr>
    <tr class="keep">
      <td class="party-cell">
        <div class="band">Indent Raised To</div>
        <div class="party-body">
          <div class="party-name">${escapeHtml(order.companyName)}</div>
          <div class="party-meta">Contact No.: ${escapeHtml(order.contactNo)}</div>
          <div class="party-address">${escapeHtml(order.address)}</div>
          <div class="party-meta">GSTIN ${escapeHtml(order.gstNumber)}</div>
        </div>
      </td>
      <td class="party-cell">
        <div class="band">Indent Raised By</div>
        <div class="party-body">
          <div class="party-name">FARE Labs Private Limited</div>
          ${raisedBy.fullName ? `<div class="party-meta">${escapeHtml(raisedBy.fullName)}</div>` : ""}
          <div class="party-meta">Contact No.: ${escapeHtml(raisedBy.phone)}</div>
          <div class="party-meta">E-mail: ${escapeHtml(raisedBy.email)}</div>
          <div class="party-address">${raisedByAddress}</div>
          <div class="party-meta">GSTIN ${FARELABS_GSTIN}</div>
        </div>
      </td>
    </tr>
    <tr class="keep">
      <td colspan="2" class="subject">
        <div class="subject-label">Subject :</div>
        <div>${escapeHtml(order.subject)}</div>
      </td>
    </tr>
    <tr class="flow">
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
    <tr class="keep">
      <td class="footer-left">
        <div>Total In Words</div>
        <div class="words">${escapeHtml(amountInIndianRupeeWords(grandTotal))}</div>
        <div class="bank-label">Bank Details:</div>
        <div class="party-meta">${notes}</div>
      </td>
      <td class="footer-right">
        <table class="totals">
          <tr><td class="lbl">Sub Total</td><td class="amt">${formatInr(subtotal)}</td></tr>
          <tr><td class="lbl">CGST${escapeHtml(halfLabel)}</td><td class="amt">${formatInr(cgstTotal)}</td></tr>
          <tr><td class="lbl">SGST${escapeHtml(halfLabel)}</td><td class="amt">${formatInr(sgstTotal)}</td></tr>
          <tr class="grand"><td class="lbl">Total</td><td class="amt">₹${formatInr(grandTotal)}</td></tr>
        </table>
      </td>
    </tr>
    <tr class="keep">
      <td colspan="2" class="subject">
        <div class="label">Terms &amp; Conditions</div>
        <div>${INDENT_TERMS}</div>
      </td>
    </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export async function generateOutOfScopeIndentPdf(order: OutOfScopeIndentPdfInput): Promise<Buffer> {
    const logoUri = logoDataUri();
    const [letterhead, creator] = await Promise.all([
        resolveLetterheadContact(order.createdBy),
        resolveIndentCreator(order.createdBy),
    ]);
    const html = buildOutOfScopeIndentHtml(order, logoUri, { ...letterhead, ...creator });
    return renderPdf(html);
}
