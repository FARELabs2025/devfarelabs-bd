import {
    FARELABS_GSTIN,
    amountInIndianWords,
    escapeHtml,
    formatDate,
    formatInr,
    logoDataUri,
    renderPdf,
} from "./pdf/documentTheme";

export interface PurchaseOrderPdfLine {
    description: string;
    make: string;
    productCode: string;
    qty: number;
    rate: number;
    discountPercent: number;
    gstPercent: number;
}

export interface PurchaseOrderPdfInput {
    poNumber: string;
    poDate: Date | string;
    scope: string;
    departmentLocation: string;
    quotationNumber: string;
    quotationDate?: Date | string;
    indentNo: string;
    indentDate: Date | string;
    vendorName: string;
    vendorAddress: string;
    vendorGst: string;
    shipToName: string;
    shipToAddress: string;
    shipToGst: string;
    packingAmount: number;
    adjustment: number;
    lines: PurchaseOrderPdfLine[];
    createdBy?: string;
}

const HEADER_ADDRESS = "L 17/3, DLF Phase II, IFFCO Chowk, MG<br/>Road, Gurgaon, Haryana - 122022, India";
const BILL_TO_ADDRESS = "L 17/3, DLF Phase II, IFFCO Chowk,<br/>MG Road, Gurgaon, Haryana-122002, India";

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

export function lineFigures(line: PurchaseOrderPdfLine) {
    const taxable = round2(line.qty * line.rate * (1 - line.discountPercent / 100));
    const gst = round2((taxable * line.gstPercent) / 100);
    return { taxable, gst, amount: round2(taxable + gst) };
}

function dashDate(value: Date | string | undefined): string {
    return formatDate(value).replace(/\//g, "-");
}

function rupee(value: number): string {
    return `&#8377;${formatInr(value)}`;
}

function inrWords(amount: number): string {
    const words = amountInIndianWords(amount)
        .replace(/ Rupees Only$/, "")
        .replace(/ Rupee Only$/, "")
        .toUpperCase();
    return `INR-${words} ONLY`;
}

function metaLine(label: string, value: string): string {
    return `<div class="meta"><span class="label">${escapeHtml(label)} :</span> ${value}</div>`;
}

function partyBlock(title: string, name: string, address: string, gstLine: string): string {
    return `
      <div class="party-title">${escapeHtml(title)}</div>
      <div class="party-name">${escapeHtml(name)}</div>
      <div class="party-address">${address}</div>
      <div class="party-gst">${gstLine}</div>
    `;
}

function buildHtml(input: PurchaseOrderPdfInput, logoUri: string): string {
    let subtotal = 0;
    let gstAmount = 0;
    const rows = input.lines
        .map((line, index) => {
            const figures = lineFigures(line);
            subtotal += figures.taxable;
            gstAmount += figures.gst;
            return `
              <tr>
                <td class="c">${index + 1}</td>
                <td class="desc">${escapeHtml(line.description)}</td>
                <td class="c">${escapeHtml(line.make)}</td>
                <td class="c">${escapeHtml(line.productCode)}</td>
                <td class="r">${formatInr(line.qty)} Nos</td>
                <td class="r">${formatInr(line.rate)}</td>
                <td class="r">${formatInr(line.discountPercent)}</td>
                <td class="r">${formatInr(figures.taxable)}</td>
                <td class="r">${formatInr(line.gstPercent)}</td>
                <td class="r">${formatInr(figures.amount)}</td>
              </tr>
            `;
        })
        .join("");

    const packing = round2(input.packingAmount);
    const taxable = round2(subtotal + packing);
    const gst = round2(gstAmount);
    const adjustment = round2(input.adjustment);
    const total = round2(taxable + gst + adjustment);

    const datedValue = (number: string, date: string) =>
        `${escapeHtml(number)}<span class="doc-date">${escapeHtml(date)}</span>`;
    const poValue = datedValue(input.poNumber, dashDate(input.poDate));
    const quotationValue = datedValue(input.quotationNumber, dashDate(input.quotationDate));
    const indentValue = datedValue(input.indentNo, dashDate(input.indentDate));

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: A4; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      color: #333333;
      font-family: Carlito, Calibri, "Segoe UI", Arial, sans-serif;
      font-size: 9pt;
      line-height: 1.25;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    table { border-collapse: collapse; width: 100%; }
    .sheet { border: 0.6pt solid #000; }
    .sheet > thead { display: table-header-group; }
    .sheet > thead > tr > td,
    .sheet > tbody > tr > td { border: 0.6pt solid #000; vertical-align: top; }
    .sheet > tbody > tr.keep,
    .sheet > tbody > tr.keep > td { break-inside: avoid; page-break-inside: avoid; }
    .header { padding: 8pt 8pt 6pt; }
    .header-table td { border: none; vertical-align: middle; }
    .logo { width: 150pt; height: auto; max-height: 48pt; }
    .org { padding-left: 8pt; }
    .org-name { font-size: 12.5pt; font-weight: 700; line-height: 1.15; }
    .org-address, .org-gst { font-size: 9pt; line-height: 1.25; }
    .title {
      font-size: 21pt;
      font-weight: 400;
      text-align: right;
      white-space: nowrap;
      padding-right: 4pt;
      color: #222;
    }
    .left { width: 53%; }
    .cell { padding: 6pt 8pt 8pt; }
    .scope { font-size: 10pt; margin-bottom: 4pt; }
    .scope .label { font-weight: 700; }
    .meta { font-size: 9pt; margin-top: 2pt; }
    .meta .label { font-weight: 700; }
    .doc-date { margin-left: 18pt; }
    .party-title { font-size: 9pt; font-weight: 700; margin-bottom: 2pt; }
    .party-name { font-size: 9pt; font-weight: 700; }
    .party-address, .party-gst { font-size: 9pt; white-space: pre-wrap; }
    .items-wrap { padding: 0; }
    .items th, .items td {
      border: 0.6pt solid #000;
      font-size: 8.5pt;
      padding: 3pt 3pt;
      vertical-align: top;
    }
    .items th:first-child, .items td:first-child { border-left: none; }
    .items th:last-child, .items td:last-child { border-right: none; }
    .items thead { display: table-header-group; }
    .items thead th { border-top: none; }
    .items tbody tr { break-inside: avoid; page-break-inside: avoid; }
    .items tbody tr:last-child td { border-bottom: none; }
    .items th {
      background: #F2F3F4;
      font-weight: 700;
      text-align: center;
    }
    .c { text-align: center; }
    .r { text-align: right; white-space: nowrap; }
    .desc { white-space: pre-wrap; }
    .terms { width: 58%; padding: 6pt 8pt 10pt; font-size: 8.5pt; line-height: 1.35; }
    .terms .heading { font-weight: 700; margin-bottom: 2pt; }
    .terms p { margin: 0 0 1pt; }
    .words { margin-top: 8pt; }
    .sign-row,
    .sign-row td { break-inside: avoid; page-break-inside: avoid; }
    .sign { padding: 10pt 8pt; }
    .price { padding: 6pt 8pt 10pt; }
    .totals { padding: 0; width: 100%; }
    .totals td { border: none; font-size: 8.5pt; padding: 1pt 0; vertical-align: top; }
    .totals .lbl { text-align: left; padding-right: 8pt; }
    .totals .amt { text-align: right; white-space: nowrap; }
    .totals .grand td { font-size: 9pt; font-weight: 700; padding-top: 3pt; }
  </style>
</head>
<body>
  <table class="sheet">
    <thead>
      <tr>
        <td colspan="2" class="header">
          <table class="header-table">
            <tr>
              <td style="width: 158pt;"><img class="logo" src="${logoUri}" alt="FARE Labs" /></td>
              <td class="org">
                <div class="org-name">FARE Labs Pvt Ltd</div>
                <div class="org-address">${HEADER_ADDRESS}</div>
                <div class="org-gst">GST IN: ${FARELABS_GSTIN}</div>
              </td>
              <td class="title">Purchase Order</td>
            </tr>
          </table>
        </td>
      </tr>
    </thead>
    <tbody>
    <tr class="keep">
      <td class="cell left">
        <div class="scope"><span class="label">Scope/ Purpose of Purchase:</span> ${escapeHtml(input.scope)}</div>
        ${metaLine("Purchase Order No. and Date", poValue)}
        ${metaLine("Quotation No. and Date", quotationValue)}
        ${metaLine("Indent No. and Date", indentValue)}
        ${metaLine("Department and Location", escapeHtml(input.departmentLocation))}
      </td>
      <td class="cell">
        ${partyBlock("Ship To:", input.shipToName, escapeHtml(input.shipToAddress), escapeHtml(input.shipToGst))}
      </td>
    </tr>
    <tr class="keep">
      <td class="cell left">
        ${partyBlock("Bill To:", "FARE Labs Private Limited", BILL_TO_ADDRESS, `GSTIN: ${FARELABS_GSTIN}`)}
      </td>
      <td class="cell">
        ${partyBlock("Vendor Details:", input.vendorName, escapeHtml(input.vendorAddress), `GST No: ${escapeHtml(input.vendorGst)}`)}
      </td>
    </tr>
    <tr>
      <td colspan="2" class="items-wrap">
        <table class="items">
          <thead>
            <tr>
              <th style="width: 6.7%;">S. No.</th>
              <th style="width: 26.7%;">Sample Description</th>
              <th style="width: 8.9%;">Make</th>
              <th style="width: 9.9%;">Product Code</th>
              <th style="width: 8%;">Qty.</th>
              <th style="width: 9.9%;">Rate &#8377;</th>
              <th style="width: 6.9%;">Disc. %</th>
              <th style="width: 9.9%;">Total Disc Price &#8377;</th>
              <th style="width: 6%;">GST %</th>
              <th style="width: 8.3%;">Amount &#8377;</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </td>
    </tr>
    <tr class="keep">
      <td class="terms">
        <div class="heading">TERMS &amp; CONDITIONS:</div>
        <p>Delivery Terms :</p>
        <p>Payment Terms : Within thirty (30) days from the date of issuance of the applicable tax invoice and test report.</p>
        <p>Mode of Transport By Supplier: As per Contract</p>
        <p>Warranty: As per Contract</p>
        <p>Penalty Clause: 1. If material is not delivered within delivery period mentioned in this purchase order then a penalty of 0.1% per day of value or Rs.1000/ per day which ever is greater to the maximum of 5% of the order value will be levied.</p>
        <p>2. For Any Delay in any supply stage the payment for that supply stage will be delayed by the time equivalent to period of delay.</p>
        <p>Traceability of CRM as per ISO 17034: NA</p>
        <p>Traceability of Calibration Certificate as per ISO 17025: NA</p>
        <p>Note :</p>
        <p>Additional Terms: Installation and on site system introduction by factory trained engineers and onsite training will be provided free of cost. The installation and commissioning of the equipment can only commence once all equipment being confirmed on-site and written confirmation that all installation pre-requisites have been taken care of.</p>
        <div class="words">Amount in words: ${escapeHtml(inrWords(total))}</div>
      </td>
      <td class="price">
        <table class="totals">
          <tr><td class="lbl">Sub Total</td><td class="amt">${rupee(subtotal)}</td></tr>
          <tr><td class="lbl">Packing, Forwarding, Freight &amp; Insurance</td><td class="amt">${rupee(packing)}</td></tr>
          <tr><td class="lbl">Total Taxable Amount</td><td class="amt">${rupee(taxable)}</td></tr>
          <tr><td class="lbl">GST Amount</td><td class="amt">${rupee(gst)}</td></tr>
          <tr><td class="lbl">Adjustment</td><td class="amt">${rupee(adjustment)}</td></tr>
          <tr class="grand"><td class="lbl">Total</td><td class="amt">${rupee(total)}</td></tr>
        </table>
      </td>
    </tr>
    <tr class="sign-row">
      <td colspan="2" class="sign">Authorized Signatory</td>
    </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export async function generatePurchaseOrderPdf(input: PurchaseOrderPdfInput): Promise<Buffer> {
    const logoUri = logoDataUri();
    return renderPdf(buildHtml(input, logoUri), {
        margin: {
            top: "18mm",
            right: "11mm",
            bottom: "18mm",
            left: "14mm",
        },
    });
}
