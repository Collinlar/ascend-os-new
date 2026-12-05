import QRCode from "qrcode";

// A partner's QR code (round 7, F1): it opens their verify page, so a
// merchant can check them by pointing a phone camera at it. Drawn on the
// server as SVG, so the page carries no QR library to the phone.

export async function PartnerQr({ url, size = 160, label }: { url: string; size?: number; label: string }) {
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#121212", light: "#FFFFFF" } });
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-block flex-none rounded-[10px] border border-neutral-200 bg-white p-1"
      style={{ width: size, height: size }}
      // The SVG comes from the qrcode library, built from our own URL.
      dangerouslySetInnerHTML={{ __html: svg.replace("<svg ", `<svg width="${size - 10}" height="${size - 10}" `) }}
    />
  );
}
