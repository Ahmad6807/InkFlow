import { capturePaperCanvas } from "./export-png";
import { PAPER_COLOR } from "./settings";

function safeFileName(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return cleaned || "handwriting";
}

/**
 * Renders the live page once, then slices the bitmap into A4 pages so a long
 * sheet becomes one multi-page PDF. Images, tables, shapes and custom fonts
 * come from the same html2canvas capture as the PNG export.
 */
export async function downloadPaperPdf(
  element: HTMLElement,
  title: string,
): Promise<void> {
  const canvas = await capturePaperCanvas(element);

  if (canvas.width === 0 || canvas.height === 0) {
    throw new Error("The page is empty, so there is nothing to export.");
  }

  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  // Keep every slice in the same A4 aspect ratio as the paper.
  const sliceHeight = Math.max(
    1,
    Math.round(canvas.width * (pageHeight / pageWidth)),
  );

  for (let offset = 0; offset < canvas.height; offset += sliceHeight) {
    const height = Math.min(sliceHeight, canvas.height - offset);
    const slice = document.createElement("canvas");
    slice.width = canvas.width;
    slice.height = height;

    const context = slice.getContext("2d");

    if (!context) {
      throw new Error("The PDF page could not be created.");
    }

    context.fillStyle = PAPER_COLOR;
    context.fillRect(0, 0, slice.width, slice.height);
    context.drawImage(
      canvas,
      0,
      offset,
      canvas.width,
      height,
      0,
      0,
      canvas.width,
      height,
    );

    if (offset > 0) {
      pdf.addPage();
    }

    pdf.addImage(
      slice.toDataURL("image/jpeg", 0.95),
      "JPEG",
      0,
      0,
      pageWidth,
      height * (pageWidth / canvas.width),
      undefined,
      "FAST",
    );
  }

  pdf.save(`${safeFileName(title)}.pdf`);
}
