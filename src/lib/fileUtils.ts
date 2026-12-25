function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractParagraphsFromDocumentXml(xml: string): string {
  const paragraphs: string[] = [];
  const pRegex = /<w:p(?:\s[^>/]*)?>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const pBody = pMatch[1]
      .replace(/<w:tab(?:\s[^>]*)?\/>/g, "\t")
      .replace(/<w:br(?:\s[^>]*)?\/>/g, "\n");
    const tRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    let line = "";

    while ((tMatch = tRegex.exec(pBody)) !== null) {
      line += decodeXmlEntities(tMatch[1]);
    }

    if (line.trim().length > 0) {
      paragraphs.push(line);
    }
  }

  return paragraphs.join("\n\n");
}

/**
 * Extracts plain text paragraphs from a `.docx` ZIP ArrayBuffer using
 * built-in `DecompressionStream('deflate-raw')` (zero external dependencies).
 */
export async function extractTextFromDocxBuffer(
  buffer: ArrayBuffer
): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Arquivo .docx inválido (assinatura ZIP não encontrada).");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  for (let i = 0; i < totalEntries; i++) {
    if (cdOffset + 46 > bytes.length) break;
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;

    const compressionMethod = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const fileNameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    if (cdOffset + 46 + fileNameLen > bytes.length) break;
    const fileName = decoder.decode(
      bytes.subarray(cdOffset + 46, cdOffset + 46 + fileNameLen)
    );

    if (fileName === "word/document.xml") {
      if (localHeaderOffset + 30 > bytes.length) {
        throw new Error("Cabeçalho local de word/document.xml fora dos limites.");
      }
      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        throw new Error("Cabeçalho local de word/document.xml inválido.");
      }
      const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      if (dataStart + compressedSize > bytes.length) {
        throw new Error("Dados comprimidos de word/document.xml corrompidos.");
      }
      const compressedSlice = bytes.subarray(
        dataStart,
        dataStart + compressedSize
      );

      let xmlText = "";
      if (compressionMethod === 0) {
        xmlText = decoder.decode(compressedSlice);
      } else if (compressionMethod === 8) {
        const ds = new DecompressionStream("deflate-raw");
        const stream = new Blob([
          compressedSlice.slice().buffer as ArrayBuffer,
        ])
          .stream()
          .pipeThrough(ds);
        xmlText = await new Response(stream).text();
      } else {
        throw new Error(
          `Método de compressão ZIP não suportado (${compressionMethod}).`
        );
      }

      return extractParagraphsFromDocumentXml(xmlText);
    }

    cdOffset += 46 + fileNameLen + extraLen + commentLen;
  }

  throw new Error("Conteúdo word/document.xml não encontrado no arquivo .docx.");
}

/**
 * Reads `.txt`, `.md`, or `.docx` files into plain text.
 */
export async function readSupportedFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    return file.text();
  }
  if (lower.endsWith(".docx")) {
    return extractTextFromDocxBuffer(await file.arrayBuffer());
  }
  throw new Error(
    "Formato não suportado. Use arquivos .txt, .md ou .docx."
  );
}

/**
 * Triggers a browser download for a `.txt` or `.md` file.
 */
export function downloadTextFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
