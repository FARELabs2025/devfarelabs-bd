import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import userDetails from "../../models/userDetails.model";
import { browserPool } from "./browserPool";

export const FARELABS_GSTIN = "06AABCF3412F1Z8";
export const FARELABS_ADDRESS = [
    "L-17/3, DLF Phase II, IFFCO Chowk, MG Road,",
    "Gurgaon, Haryana- 122001",
    "India",
];

const ONES = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
];

const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

export interface LetterheadContact {
    email: string;
    phone: string;
}

function twoDigit(value: number): string {
    if (value < 20) return ONES[value];
    const tens = Math.floor(value / 10);
    const ones = value % 10;
    return ones ? `${TENS[tens]} ${ONES[ones]}` : TENS[tens];
}

function threeDigit(value: number): string {
    if (value === 0) return "";
    const hundred = Math.floor(value / 100);
    const rest = value % 100;
    const parts: string[] = [];
    if (hundred) parts.push(`${ONES[hundred]} Hundred`);
    if (rest) parts.push(twoDigit(rest));
    return parts.join(" ");
}

export function amountInIndianWords(amount: number): string {
    if (!Number.isFinite(amount) || amount <= 0) return "Zero Rupees Only";

    const rounded = Math.round(amount * 100) / 100;
    const rupees = Math.floor(rounded);
    const paise = Math.round((rounded - rupees) * 100);

    const crore = Math.floor(rupees / 10000000);
    const lakh = Math.floor((rupees % 10000000) / 100000);
    const thousand = Math.floor((rupees % 100000) / 1000);
    const rest = rupees % 1000;

    const parts: string[] = [];
    if (crore) parts.push(`${threeDigit(crore)} Crore`);
    if (lakh) parts.push(`${threeDigit(lakh)} Lakh`);
    if (thousand) parts.push(`${threeDigit(thousand)} Thousand`);
    if (rest) parts.push(threeDigit(rest));

    const rupeeLabel = rupees === 1 ? "Rupee" : "Rupees";
    let result = parts.length ? `${parts.join(" ")} ${rupeeLabel}` : `Zero ${rupeeLabel}`;
    if (paise) {
        result += ` and ${twoDigit(paise)} Paise`;
    }
    return `${result} Only`;
}

function wordsWithoutSuffix(amount: number): string {
    return amountInIndianWords(amount)
        .replace(/ Rupees? Only$/, "")
        .replace(/ Rupee Only$/, "");
}

export function amountInInrWords(amount: number): string {
    return `INR ${wordsWithoutSuffix(amount)} Only`;
}

export function amountInIndianRupeeWords(amount: number): string {
    return `Indian Rupee ${wordsWithoutSuffix(amount)} Only`;
}

export function escapeHtml(value: unknown): string {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export function formatInr(value: number): string {
    return Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

export function formatPct(value: number): string {
    const n = Number(value || 0);
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export function formatDate(value: Date | string | undefined): string {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getFullYear()}`;
}

export function kvRow(label: string, value: string): string {
    return `<tr>
      <td class="k">${escapeHtml(label)}</td>
      <td class="colon">:</td>
      <td class="v">${escapeHtml(value)}</td>
    </tr>`;
}

export function logoDataUri(): string {
    const logoPath = path.resolve(__dirname, "..", "..", "images", "fare_labs_logo.png");
    const logoBase64 = fs.readFileSync(logoPath, { encoding: "base64" });
    return `data:image/png;base64,${logoBase64}`;
}

function contactFromUser(user: { email?: string; mobile?: string } | null | undefined): LetterheadContact {
    return {
        email: user?.email || "",
        phone: user?.mobile || "",
    };
}

export async function resolveLetterheadContact(
    createdBy: mongoose.Types.ObjectId | string | undefined
): Promise<LetterheadContact> {
    if (!createdBy) return { email: "", phone: "" };

    const creator = await userDetails
        .findOne({ _id: createdBy, isActive: true, safeDelete: false })
        .populate("role", "roleName")
        .select("email mobile createdBy role");

    if (!creator) return { email: "", phone: "" };

    const roleName = String(
        (creator.role as { roleName?: string } | undefined)?.roleName || ""
    ).toLowerCase();

    if (roleName === "manager") {
        return contactFromUser(creator);
    }

    if (creator.createdBy) {
        const manager = await userDetails
            .findOne({ _id: creator.createdBy, isActive: true, safeDelete: false })
            .select("email mobile");
        if (manager) return contactFromUser(manager);
    }

    return contactFromUser(creator);
}

export function letterheadHtml(options: {
    title: string;
    email: string;
    phone: string;
    logoUri: string;
}): string {
    const { title, email, phone, logoUri } = options;
    return `
      <table class="header-table">
        <tr>
          <td class="logo-cell"><img class="logo" src="${logoUri}" alt="FARELABS" /></td>
          <td class="co-cell">
            <div class="co-name">FARE Labs Private Limited</div>
            <div class="co-meta">
              Company ID : ${escapeHtml(email)}<br/>
              Contact No.: ${escapeHtml(phone)}<br/>
              ${FARELABS_ADDRESS.map(escapeHtml).join("<br/>")}<br/>
              GSTIN ${FARELABS_GSTIN}<br/>
              Website: www.farelabs.com
            </div>
          </td>
          <td class="title-cell"><div class="doc-title">${escapeHtml(title)}</div></td>
        </tr>
      </table>
    `;
}

export const documentCss = `
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      color: #222;
      font-family: "Open Sans", "Noto Sans", "DejaVu Sans", "Segoe UI", Arial, sans-serif;
      font-size: 10.5px;
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .watermark {
      position: fixed;
      top: 42%;
      left: 8%;
      width: 84%;
      text-align: center;
      font-size: 52px;
      font-weight: 700;
      color: rgba(160, 160, 160, 0.28);
      transform: rotate(-32deg);
      pointer-events: none;
      z-index: 0;
      letter-spacing: 2px;
    }
    table { border-collapse: collapse; width: 100%; position: relative; z-index: 1; }
    .page { border: 1px solid #8f8f8f; }
    .page > tbody > tr > td { border: 1px solid #8f8f8f; vertical-align: top; }
    .header { padding: 10px 12px 12px; }
    .header-table td { border: none; vertical-align: middle; }
    .logo-cell { width: 200px; padding-right: 10px; text-align: center; vertical-align: middle; }
    .logo { width: 190px; height: auto; max-height: 62px; display: inline-block; margin: 0 auto; vertical-align: middle; }
    .co-cell { padding: 0 8px; vertical-align: middle; }
    .co-name { text-align: left; font-weight: 700; font-size: 15px; margin-bottom: 4px; color: #111; }
    .co-meta { text-align: left; font-size: 10px; line-height: 1.4; color: #333; }
    .title-cell { width: 170px; vertical-align: middle; }
    .doc-title { font-size: 30px; font-weight: 400; text-align: right; padding-right: 4px; color: #111; }
    .kv { width: 100%; }
    .kv td { border: none; padding: 1px 10px; vertical-align: top; }
    .kv .k { width: 128px; white-space: nowrap; font-weight: 400; }
    .kv .colon { width: 10px; font-weight: 700; }
    .kv .v { font-weight: 700; }
    .band {
      background: #ececec;
      font-weight: 700;
      padding: 5px 10px;
      border-bottom: 1px solid #8f8f8f;
    }
    .party-cell { padding: 0; }
    .party-body { padding: 8px 10px; min-height: 88px; }
    .party-name { font-weight: 700; margin-bottom: 3px; }
    .party-address, .party-meta { line-height: 1.4; }
    .subject { padding: 10px 12px 12px; }
    .subject .label { margin-bottom: 6px; }
    .items-wrap { padding: 0; }
    .items { width: 100%; border: none; }
    .items th, .items td {
      border: none;
      border-right: 1px solid #8f8f8f;
      padding: 5px 6px;
      font-size: 10px;
    }
    .items th:last-child, .items td:last-child { border-right: none; }
    .items th {
      text-align: center;
      font-weight: 700;
      background: #ececec;
      border-bottom: 1px solid #8f8f8f;
    }
    .items tbody tr td { border-bottom: 1px solid #dcdcdc; }
    .items tbody tr:last-child td { border-bottom: none; }
    .c { text-align: center; }
    .r { text-align: right; white-space: nowrap; }
    .desc { white-space: pre-wrap; }
    .footer-left { padding: 10px 12px; font-size: 10px; line-height: 1.4; }
    .footer-right { padding: 0; width: 42%; }
    .footer-stack { height: 100%; }
    .footer-stack > tbody > tr > td { border: none; }
    .words { font-weight: 700; font-style: italic; margin: 4px 0 12px; }
    .notes-label { margin-bottom: 4px; }
    .totals { padding: 8px 12px; }
    .totals td { border: none; padding: 2px 0; }
    .totals .lbl { text-align: right; padding-right: 18px; }
    .totals .amt { text-align: right; white-space: nowrap; width: 96px; }
    .grand td { font-weight: 700; padding-top: 4px; }
    .sign {
      border-top: 1px solid #8f8f8f;
      text-align: center;
      padding: 16px 8px 12px;
      height: 100%;
      min-height: 140px;
      vertical-align: top;
    }
    .sign-inner {
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
      min-height: 140px;
    }
    .sign-name { font-weight: 700; margin-bottom: 8px; }
    .sign-img { max-height: 70px; max-width: 150px; }
    .sign-spacer { flex: 1 1 auto; min-height: 48px; }
    .sign-label { margin-top: auto; padding-top: 12px; }
`;

const defaultFooterTemplate = `
                <div style="width:100%; font-family: 'Open Sans', Arial, sans-serif; font-size:9px; color:#555; text-align:center;">
                    Page <span class="pageNumber"></span> of <span class="totalPages"></span>
                </div>
            `;

const defaultPdfMargin = {
    top: "12mm",
    right: "15mm",
    bottom: "18mm",
    left: "15mm",
};

export async function renderPdf(
    html: string,
    options?: { footerTemplate?: string; margin?: { top: string; right: string; bottom: string; left: string } }
): Promise<Buffer> {
    const browser = await browserPool.getBrowser();
    let page = null;

    try {
        page = await browser.newPage();
        await page.setDefaultNavigationTimeout(30000);
        await page.setDefaultTimeout(30000);
        await page.setRequestInterception(true);
        page.on("request", (req) => {
            if (req.url().startsWith("data:")) {
                req.continue();
                return;
            }
            if (["stylesheet", "font", "image"].includes(req.resourceType())) {
                req.abort();
                return;
            }
            req.continue();
        });

        await page.setContent(html, {
            waitUntil: "domcontentloaded",
            timeout: 30000,
        });

        const pdfBuffer = await page.pdf({
            format: "A4",
            printBackground: true,
            margin: options?.margin ?? defaultPdfMargin,
            preferCSSPageSize: true,
            displayHeaderFooter: true,
            headerTemplate: "<span></span>",
            footerTemplate: options?.footerTemplate ?? defaultFooterTemplate,
        });

        return Buffer.from(pdfBuffer);
    } finally {
        if (page && !page.isClosed()) {
            try {
                await page.close();
            } catch {
                // ignore close errors
            }
        }
        browserPool.releaseBrowser(browser);
    }
}
