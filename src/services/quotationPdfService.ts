import fs from "fs";
import path from "path";
import { IQuotation, CustomerDetails } from "../models/quotation.model";
import {
    amountInInrWords,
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

export interface QuotationPdfCreator {
    email?: string;
    fullName?: string;
    signature?: string;
}

function partyAddress(party: CustomerDetails): string {
    const lines = (party.address || [])
        .map((address) => address.full_address)
        .filter(Boolean);
    return lines.join(", ");
}

function partyBlock(party: CustomerDetails): string {
    const company = escapeHtml(party.company_name);
    const address = escapeHtml(partyAddress(party));
    const others = party.others ? `<div class="party-name">${escapeHtml(party.others)}</div>` : "";
    const mobile = escapeHtml(party.mobile_no);
    const email = escapeHtml(party.email);
    return `
      <div class="party-name">${company}</div>
      <div class="party-address">${address}</div>
      ${others}
      <div class="party-meta">Contact No.: ${mobile}</div>
      <div class="party-meta">E-mail: ${email}</div>
    `;
}

async function signatureDataUri(signature?: string): Promise<string> {
    if (!signature) return "";
    const trimmed = signature.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("data:")) return trimmed;

    const localPath = trimmed.replace(/^\//, "");
    if (localPath.startsWith("uploads") || fs.existsSync(trimmed)) {
        const filePath = fs.existsSync(trimmed)
            ? trimmed
            : path.join(process.cwd(), localPath);
        if (fs.existsSync(filePath)) {
            const buf = fs.readFileSync(filePath);
            return `data:image/png;base64,${buf.toString("base64")}`;
        }
    }

    if (!/^https?:\/\//i.test(trimmed)) return "";

    try {
        const response = await fetch(trimmed);
        if (!response.ok) return "";
        const buf = Buffer.from(await response.arrayBuffer());
        const contentType = response.headers.get("content-type") || "image/png";
        return `data:${contentType};base64,${buf.toString("base64")}`;
    } catch {
        return "";
    }
}

function buildQuotationHtml(
    quotation: IQuotation,
    creator: QuotationPdfCreator | null,
    logoUri: string,
    signatureUri: string,
    letterhead: { email: string; phone: string }
): string {
    const products = quotation.products || [];
    let subtotal = 0;
    let tax = 0;
    let grandTotal = 0;
    const igstRates = new Set<number>();

    const rows = products
        .map((product, index) => {
            const qty = Number(product.qty) || 0;
            const rate = Number(product.rate) || 0;
            const lineSubtotal = qty * rate;
            const igstPct = Number(product.igst?.percentage) || 0;
            const igstAmt = Number(product.igst?.amt) || 0;
            const lineTotal = Number(product.total_amount) || lineSubtotal + igstAmt;
            const cgstAmt = Math.round((igstAmt / 2) * 100) / 100;
            const sgstAmt = Math.round((igstAmt - cgstAmt) * 100) / 100;

            subtotal += lineSubtotal;
            tax += igstAmt;
            grandTotal += lineTotal;
            igstRates.add(igstPct);

            return `
          <tr>
            <td class="c">${index + 1}</td>
            <td class="desc">${escapeHtml(product.item_description).replace(/\n/g, "<br/>")}</td>
            <td class="c">${escapeHtml(product.hsn_sac)}</td>
            <td class="r">${formatInr(qty)}</td>
            <td class="r">${formatInr(rate)}</td>
            <td class="r">${formatInr(cgstAmt)}</td>
            <td class="r">${formatInr(sgstAmt)}</td>
            <td class="r">${formatInr(lineSubtotal)}</td>
          </tr>
        `;
        })
        .join("");

    const halfTax = Math.round((tax / 2) * 100) / 100;
    const otherHalf = Math.round((tax - halfTax) * 100) / 100;
    const singleRate = igstRates.size === 1 ? [...igstRates][0] / 2 : undefined;
    const cgstLabel = singleRate === undefined ? "CGST" : `CGST (${formatPct(singleRate)}%)`;
    const sgstLabel = singleRate === undefined ? "SGST" : `SGST (${formatPct(singleRate)}%)`;
    const notes = escapeHtml(quotation.note || "").replace(/\n/g, "<br/>");
    const signatureHtml = signatureUri
        ? `<img class="sign-img" src="${signatureUri}" alt="Authorized signature" />`
        : "";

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
            title: "Quotation",
            email: letterhead.email,
            phone: letterhead.phone,
            logoUri,
        })}
      </td>
    </tr>
    <tr>
      <td>
        <table class="kv">
          ${kvRow("Quotation No.", quotation.quotation_no)}
          ${kvRow("Quotation Date", formatDate(quotation.quotation_date))}
        </table>
      </td>
      <td>
        <table class="kv">
          ${kvRow("Place Of Supply", quotation.place_of_supply)}
          ${kvRow("Sales person", quotation.sales_person)}
          ${kvRow("Contact Number", quotation.contact_number)}
        </table>
      </td>
    </tr>
    <tr>
      <td class="party-cell">
        <div class="band">Bill To</div>
        <div class="party-body">${partyBlock(quotation.bill_to)}</div>
      </td>
      <td class="party-cell">
        <div class="band">Ship To</div>
        <div class="party-body">${partyBlock(quotation.ship_to)}</div>
      </td>
    </tr>
    <tr>
      <td colspan="2" class="subject">
        <div class="label">Subject :</div>
        <div>${escapeHtml(quotation.subject)}</div>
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
        <div class="words">${escapeHtml(amountInInrWords(grandTotal))}</div>
        <div class="notes-label">Notes</div>
        <div>${notes}</div>
      </td>
      <td class="footer-right">
        <table class="footer-stack">
          <tr>
            <td class="totals">
              <table>
                <tr><td class="lbl">Sub Total</td><td class="amt">${formatInr(subtotal)}</td></tr>
                <tr><td class="lbl">${escapeHtml(cgstLabel)}</td><td class="amt">${formatInr(halfTax)}</td></tr>
                <tr><td class="lbl">${escapeHtml(sgstLabel)}</td><td class="amt">${formatInr(otherHalf)}</td></tr>
                <tr class="grand"><td class="lbl">Total</td><td class="amt">₹${formatInr(grandTotal)}</td></tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="sign">
              <div class="sign-inner">
                <div class="sign-name">${escapeHtml(quotation.sales_person || creator?.fullName || "")}</div>
                ${signatureHtml}
                <div class="sign-spacer"></div>
                <div class="sign-label">Authorized Signature</div>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function generateQuotationPdf(
    quotation: IQuotation,
    creator: QuotationPdfCreator | null
): Promise<Buffer> {
    const logoUri = logoDataUri();
    const signatureUri = await signatureDataUri(creator?.signature);
    const letterhead = await resolveLetterheadContact(quotation.createdBy);
    const html = buildQuotationHtml(quotation, creator, logoUri, signatureUri, letterhead);
    return renderPdf(html);
}
