import { splitTransferredFiles } from "../chat/workspaceFileDrop";

const IMAGE_EXTENSION_TO_MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  heic: "image/heic",
  heif: "image/heif",
};

function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  if (file.type.length > 0 && file.type !== "application/octet-stream") return false;
  return fileExtension(file.name) in IMAGE_EXTENSION_TO_MIME;
}

export function resolveImageMimeType(file: File): string {
  if (file.type.startsWith("image/")) return file.type;
  return IMAGE_EXTENSION_TO_MIME[fileExtension(file.name)] ?? "image/png";
}

/**
 * Extracts image files from a paste or drag-and-drop DataTransfer, handling both
 * `items` (clipboard screenshots, dragged files) and `files` (macOS Finder copies).
 */
export function extractImageFiles(dataTransfer: DataTransfer | null | undefined): File[] {
  if (!dataTransfer) return [];
  const transferred = splitTransferredFiles(dataTransfer).files;
  const candidates = transferred.length > 0 ? transferred : Array.from(dataTransfer.files);
  return candidates.filter(isImageFile);
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export function defaultImageAlt(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "") || "image";
}

export function formatMarkdownImage(alt: string, assetUrl: string): string {
  const escapedAlt = alt.replaceAll("[", "\\[").replaceAll("]", "\\]");
  const dest = /[\s()<>]/.test(assetUrl) ? `<${assetUrl}>` : assetUrl;
  return `![${escapedAlt}](${dest})`;
}
