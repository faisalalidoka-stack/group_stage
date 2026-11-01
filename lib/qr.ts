import QRCode from "qrcode";

/** Crisp, scalable QR code as an image source (good for screens and print). */
export async function qrSvgDataUrl(text: string, margin = 1): Promise<string> {
  const svg = await QRCode.toString(text, {
    type: "svg",
    margin,
    errorCorrectionLevel: "M",
  });

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function qrSvgString(text: string, margin = 2): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    margin,
    errorCorrectionLevel: "M",
  });
}

/** High-resolution PNG for downloads and sharing in chat apps. */
export async function qrPngDataUrl(
  text: string,
  width = 1024,
  margin = 2
): Promise<string> {
  return QRCode.toDataURL(text, {
    width,
    margin,
    errorCorrectionLevel: "M",
  });
}
