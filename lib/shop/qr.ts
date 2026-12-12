import "server-only";

import QRCode from "qrcode";

/** The Shop's QR code as SVG, drawn on the server (spec 7). */
export function shopQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#121212", light: "#FFFFFF" } });
}
