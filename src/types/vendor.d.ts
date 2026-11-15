// Minimal types for the two build-time libraries that ship none (used only by src/lib/brand.ts).
declare module 'wawoff2' {
  const wawoff2: { decompress(input: Uint8Array): Promise<Uint8Array> };
  export default wawoff2;
}

declare module 'opentype.js' {
  namespace opentype {
    interface BoundingBox {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
    interface Path {
      getBoundingBox(): BoundingBox;
      toPathData(decimalPlaces?: number): string;
    }
    interface Font {
      getPath(text: string, x: number, y: number, fontSize: number): Path;
      getAdvanceWidth(text: string, fontSize: number): number;
    }
    function parse(buffer: ArrayBuffer): Font;
  }
  export default opentype;
}
