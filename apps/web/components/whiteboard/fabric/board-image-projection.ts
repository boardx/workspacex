import { FabricImage, FixedLayout, Group, LayoutManager, Rect, Textbox } from "fabric";
import type { BoardFabricObject } from "./board-fabric-object";

type ImageContent = Extract<NonNullable<BoardFabricObject["boardContent"]>, { type: "image" }>;
type LoadedBoardImage = BoardFabricObject & { boardContent: ImageContent; imageAssetUrl: string };

export function hasBoardImageSource(object: BoardFabricObject): object is LoadedBoardImage {
  return object.kind === "image" && object.boardContent?.type === "image" &&
    object.boardContent.status === "ready" && Boolean(object.imageAssetUrl);
}

/** Updates the projection while retaining the native image for this asset URL. */
export class BoardImageProjection extends Group {
  private readonly bitmap: FabricImage;
  private readonly outline: Rect;
  private readonly image: HTMLImageElement;
  private readonly source: string;
  private errorLabel: Textbox | null = null;

  constructor(object: LoadedBoardImage) {
    const image = new Image();
    const bitmap = new FabricImage(image, { originX: "center", originY: "center" });
    const outline = new Rect({ originX: "center", originY: "center", fill: "transparent" });
    super([bitmap, outline], {
      width: object.geometry.width, height: object.geometry.height, strokeWidth: 0,
      layoutManager: new LayoutManager(new FixedLayout()),
    });
    this.bitmap = bitmap;
    this.outline = outline;
    this.image = image;
    this.source = object.imageAssetUrl;
    this.update(object);
    image.onload = () => {
      bitmap.setElement(image, { width: bitmap.width, height: bitmap.height });
      bitmap.set("dirty", true);
      this.canvas?.requestRenderAll();
    };
    image.onerror = () => {
      bitmap.set("visible", false);
      this.errorLabel = new Textbox("图片无法显示", {
        originX: "center", originY: "center", fontSize: 14, textAlign: "center",
        width: this.width, fill: "#52525B",
      });
      this.add(this.errorLabel);
      this.errorLabel.set({ left: 0, top: 0 });
      this.canvas?.requestRenderAll();
    };
    image.src = this.source;
  }

  matches(object: BoardFabricObject) {
    return hasBoardImageSource(object) && this.source === object.imageAssetUrl;
  }

  update(object: LoadedBoardImage) {
    const { boardContent: content, geometry } = object;
    const { width, height } = geometry;
    const sourceWidth = content.intrinsicWidth * content.crop.width;
    const sourceHeight = content.intrinsicHeight * content.crop.height;
    const scaleX = width / sourceWidth;
    const scaleY = height / sourceHeight;
    const radius = Math.min(content.cornerRadius, width / 2, height / 2);
    const clip = this.bitmap.clipPath instanceof Rect ? this.bitmap.clipPath : new Rect({ originX: "center", originY: "center" });
    clip.set({ width: sourceWidth, height: sourceHeight, rx: radius / scaleX, ry: radius / scaleY });
    this.bitmap.set({
      left: 0, top: 0, width: sourceWidth, height: sourceHeight, scaleX, scaleY,
      cropX: content.intrinsicWidth * content.crop.x, cropY: content.intrinsicHeight * content.crop.y,
      opacity: content.opacity, clipPath: clip,
    });
    const strokeWidth = Math.min(content.borderWidth, width, height);
    const outlineRadius = Math.max(0, radius - strokeWidth / 2);
    this.outline.set({
      left: 0, top: 0, width: width - strokeWidth, height: height - strokeWidth,
      rx: outlineRadius, ry: outlineRadius, stroke: content.borderColor, strokeWidth, opacity: content.opacity,
    });
    this.image.alt = content.fileName;
    this.errorLabel?.set({ width });
    this.set({ width, height, dirty: true });
  }

  override dispose() {
    this.image.onload = null;
    this.image.onerror = null;
    this.image.removeAttribute("src");
    super.dispose();
  }
}
