import JsBarcode from "jsbarcode";
import QRCode from "qrcode";
import type { CodeLayer } from "@openpack3d/document";

const jsFormat: Record<Exclude<CodeLayer["format"], "qr">, string> = {
  ean13: "EAN13",
  upca: "UPC",
  code128: "CODE128",
};

/** Renders a QR code or barcode to SVG markup. Throws on invalid values (e.g. bad EAN check digit). */
export async function codeToSvg(
  layer: Pick<CodeLayer, "format" | "value" | "fill" | "background">,
): Promise<string> {
  if (layer.format === "qr") {
    return QRCode.toString(layer.value || " ", {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: layer.fill, light: layer.background },
    });
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  JsBarcode(svg, layer.value, {
    format: jsFormat[layer.format],
    lineColor: layer.fill,
    background: layer.background,
    margin: 6,
    fontSize: 16,
    xmlDocument: document,
  });
  return new XMLSerializer().serializeToString(svg);
}

export function validateCode(format: CodeLayer["format"], value: string): string | null {
  if (format === "qr")
    return value.length > 0 && value.length < 1500 ? null : "QR content must be 1–1500 characters.";
  if (format === "ean13") return /^\d{12,13}$/.test(value) ? null : "EAN-13 needs 12 or 13 digits.";
  if (format === "upca") return /^\d{11,12}$/.test(value) ? null : "UPC-A needs 11 or 12 digits.";
  return value.length > 0 ? null : "Enter a value.";
}
