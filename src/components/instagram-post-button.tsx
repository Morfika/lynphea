import { useEffect, useState } from "react";
import { Archive, Download, Instagram, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fetchIndexCatalog,
  type ProductImage,
  type PublicCatalogProduct,
} from "@/lib/supabase-data";
import { money } from "@/lib/store";
import { createZipBlob } from "@/lib/zip";

const PAGE_SIZE = 100;
const POST_WIDTH = 1080;
const POST_HEIGHT = 1350;

function getProductImages(product: PublicCatalogProduct) {
  const cover = product.images.find((image) => image.is_cover) ?? product.images[0];
  return {
    cover,
    secondary: product.images.filter((image) => image.id !== cover?.id).slice(0, 3),
  };
}

function loadImage(image: ProductImage) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.crossOrigin = "anonymous";
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error(`No se pudo cargar la imagen ${image.url}`));
    element.src = image.url;
  });
}

function roundRectPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

function drawImageCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.save();
  roundRectPath(context, x, y, width, height, radius);
  context.clip();
  context.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
  context.restore();
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);

  if (lines.length > maxLines) {
    lines.length = maxLines;
    let lastLine = lines[maxLines - 1] ?? "";
    while (lastLine && context.measureText(`${lastLine}…`).width > maxWidth) {
      lastLine = lastLine.slice(0, -1);
    }
    lines[maxLines - 1] = `${lastLine.trimEnd()}…`;
  }
  return lines;
}

function canvasToBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("No se pudo crear el archivo PNG."));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

function drawSinglePhotoMessage(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  context.save();
  context.fillStyle = "#fbf8f6";
  roundRectPath(context, x, y, width, height, radius);
  context.fill();
  context.fillStyle = "#8b7169";
  context.font = 'italic 38px "Cormorant Garamond", Georgia, serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  const lines = wrapText(context, "Un toque especial para ti", width - 48, 3);
  const lineHeight = 46;
  lines.forEach((line, index) => {
    const offset = (index - (lines.length - 1) / 2) * lineHeight;
    context.fillText(line, x + width / 2, y + height / 2 + offset);
  });
  context.restore();
}

function slugify(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "producto"
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function createPostBlob(product: PublicCatalogProduct) {
  const { cover, secondary } = getProductImages(product);
  if (!cover) throw new Error("Este producto todavía no tiene una imagen de portada.");

  await document.fonts.ready;
  const images = await Promise.all([cover, ...secondary].map(loadImage));
  const canvas = document.createElement("canvas");
  canvas.width = POST_WIDTH;
  canvas.height = POST_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Tu navegador no pudo preparar la imagen.");

  const isPro = product.linea === "LYNPHEA PRO";
  const background = isPro ? "#f5eee7" : "#faf0ef";
  context.fillStyle = background;
  context.fillRect(0, 0, POST_WIDTH, POST_HEIGHT);

  context.fillStyle = "#292321";
  context.font = '600 27px "Jost", Arial, sans-serif';
  context.fillText("LYNPHEA", 64, 82);
  context.fillStyle = "#8b7770";
  context.font = '500 18px "Jost", Arial, sans-serif';
  context.fillText("MAKEUP & BEAUTY", 64, 112);

  const galleryX = 64;
  const galleryY = 158;
  const galleryWidth = 952;
  const galleryHeight = 812;
  const galleryGap = 22;
  const radius = 30;

  if (secondary.length === 0) {
    drawImageCover(context, images[0]!, galleryX, galleryY, galleryWidth, galleryHeight, radius);
  } else {
    const mainWidth = 640;
    const sideX = galleryX + mainWidth + galleryGap;
    const sideWidth = galleryWidth - mainWidth - galleryGap;
    const imageGap = 18;
    drawImageCover(context, images[0]!, galleryX, galleryY, mainWidth, galleryHeight, radius);
    if (secondary.length === 1) {
      const thumbHeight = Math.round(galleryHeight * 0.44);
      drawImageCover(context, images[1]!, sideX, galleryY, sideWidth, thumbHeight, radius * 0.72);
      drawSinglePhotoMessage(
        context,
        sideX,
        galleryY + thumbHeight + imageGap,
        sideWidth,
        galleryHeight - thumbHeight - imageGap,
        radius * 0.72,
      );
    } else {
      const thumbHeight = (galleryHeight - imageGap * (secondary.length - 1)) / secondary.length;
      secondary.forEach((_, index) => {
        drawImageCover(
          context,
          images[index + 1]!,
          sideX,
          galleryY + index * (thumbHeight + imageGap),
          sideWidth,
          thumbHeight,
          radius * 0.72,
        );
      });
    }
  }

  context.fillStyle = "#9c8175";
  context.font = '500 20px "Jost", Arial, sans-serif';
  context.fillText(isPro ? "LYNPHEA PRO" : "LYNPHEA DAILY", 64, 1034);

  context.fillStyle = "#292321";
  context.font = '500 57px "Cormorant Garamond", Georgia, serif';
  const titleLines = wrapText(context, product.nombre, 670, 2);
  titleLines.forEach((line, index) => context.fillText(line, 64, 1104 + index * 64));

  context.textAlign = "right";
  context.font = '500 31px "Jost", Arial, sans-serif';
  context.fillText(product.precio > 0 ? money(product.precio) : "Consultar", 1016, 1100);
  context.textAlign = "left";

  context.fillStyle = "#9b8d87";
  context.font = '500 18px "Jost", Arial, sans-serif';
  context.fillText(product.sku.toUpperCase(), 64, 1253);
  context.strokeStyle = isPro ? "#d9c6b5" : "#e7cbca";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(64, 1285);
  context.lineTo(1016, 1285);
  context.stroke();

  return canvasToBlob(canvas);
}

export function InstagramPostButton() {
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState<PublicCatalogProduct[]>([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setLoadError(false);

    const loadProducts = async () => {
      const firstPage = await fetchIndexCatalog(false, { page: 1, pageSize: PAGE_SIZE });
      const loadedProducts = [...firstPage.products];
      const pageCount = Math.ceil(firstPage.totalCount / PAGE_SIZE);
      for (let page = 2; page <= pageCount; page += 1) {
        const result = await fetchIndexCatalog(false, { page, pageSize: PAGE_SIZE });
        loadedProducts.push(...result.products);
      }
      if (active) setProducts(loadedProducts);
    };

    void loadProducts()
      .catch((error: unknown) => {
        console.error("No se pudieron cargar los productos para el post:", error);
        if (active) {
          setLoadError(true);
          toast.error("No se pudieron cargar los productos del catálogo público.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, retryCount]);

  useEffect(() => {
    if (!products.some((product) => product.id === selectedProductId)) {
      setSelectedProductId(products[0]?.id ?? "");
    }
  }, [products, selectedProductId]);

  const selectedProduct = products.find((product) => product.id === selectedProductId);
  const { cover, secondary } = selectedProduct
    ? getProductImages(selectedProduct)
    : { cover: undefined, secondary: [] };
  const previewBackground =
    selectedProduct?.linea === "LYNPHEA PRO" ? "bg-[#f5eee7]" : "bg-[#faf0ef]";
  const productsWithCover = products.filter((product) => getProductImages(product).cover);
  const isDownloading = downloading || downloadingAll;

  const handleDownload = async () => {
    if (!selectedProduct) return;
    setDownloading(true);
    try {
      const blob = await createPostBlob(selectedProduct);
      downloadBlob(blob, `lynphea-post-${slugify(selectedProduct.nombre)}.png`);
      toast.success("Post descargado en formato PNG.");
    } catch (error) {
      console.error("No se pudo generar el post de Instagram:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "No se pudo generar la imagen. Verifica que las fotos se puedan descargar.",
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadAll = async () => {
    if (productsWithCover.length === 0) {
      toast.error("No hay productos con imagen de portada para incluir en el ZIP.");
      return;
    }

    setDownloadingAll(true);
    setBatchProgress({ done: 0, total: productsWithCover.length });
    const files: { name: string; data: Blob }[] = [];
    const failedProducts: string[] = [];
    const productsWithoutCover = products.filter((product) => !getProductImages(product).cover);

    try {
      for (let index = 0; index < productsWithCover.length; index += 1) {
        const product = productsWithCover[index]!;
        try {
          const blob = await createPostBlob(product);
          files.push({
            name: `posts/${slugify(product.sku)}-${slugify(product.id)}-${slugify(product.nombre)}.png`,
            data: blob,
          });
        } catch (error) {
          console.error(`No se pudo generar el post de "${product.nombre}":`, error);
          failedProducts.push(product.nombre);
        }
        setBatchProgress({ done: index + 1, total: productsWithCover.length });
      }

      if (files.length === 0) {
        toast.error("No se pudo generar ningún post para el ZIP. Revisa las imágenes de producto.");
        return;
      }

      const zip = await createZipBlob(files);
      downloadBlob(zip, "lynphea-posts-instagram.zip");
      const omittedProducts = [...productsWithoutCover, ...failedProducts];
      if (omittedProducts.length > 0) {
        const names = [...productsWithoutCover.map((product) => product.nombre), ...failedProducts];
        const examples = names.slice(0, 3).join(", ");
        toast.warning(
          `${files.length} posts incluidos; ${omittedProducts.length} producto(s) omitido(s)` +
            (examples ? `: ${examples}${names.length > 3 ? "…" : ""}.` : "."),
        );
      } else {
        toast.success(`${files.length} posts descargados en un solo ZIP.`);
      }
    } catch (error) {
      console.error("No se pudo crear el ZIP de posts de Instagram:", error);
      toast.error(error instanceof Error ? error.message : "No se pudo preparar el archivo ZIP.");
    } finally {
      setDownloadingAll(false);
      setBatchProgress(null);
    }
  };

  return (
    <>
      <Button variant="outline" className="gap-2" onClick={() => setOpen(true)}>
        <Instagram className="h-4 w-4" />
        <span>Descargar post</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Crear post para Instagram</DialogTitle>
            <DialogDescription>
              Elige un producto y descarga una imagen vertical lista para publicar.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex min-h-56 items-center justify-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Cargando productos del catálogo…
            </div>
          ) : loadError ? (
            <div className="flex min-h-56 flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm text-muted-foreground">
                No se pudo cargar el catálogo para preparar el post.
              </p>
              <Button variant="outline" onClick={() => setRetryCount((count) => count + 1)}>
                Intentar de nuevo
              </Button>
            </div>
          ) : products.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No hay productos disponibles en el catálogo público.
            </p>
          ) : (
            <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
              <div
                className={`mx-auto flex aspect-[4/5] w-full max-w-[390px] flex-col overflow-hidden rounded-xl p-[5%] shadow-sm ${previewBackground}`}
                aria-label="Vista previa del post"
              >
                <div className="mb-[4%] flex shrink-0 items-start justify-between">
                  <div>
                    <p className="font-medium tracking-[0.18em] text-foreground">LYNPHEA</p>
                    <p className="text-[9px] tracking-[0.14em] text-muted-foreground">
                      MAKEUP & BEAUTY
                    </p>
                  </div>
                  <span className="rounded-full bg-white/80 px-2.5 py-1 text-[9px] uppercase tracking-[0.14em] text-foreground/70">
                    {selectedProduct?.linea === "LYNPHEA PRO" ? "Pro" : "Daily"}
                  </span>
                </div>

                <div
                  className={`grid min-h-0 flex-1 gap-[3%] ${secondary.length > 0 ? "grid-cols-[minmax(0,2.1fr)_minmax(0,0.9fr)]" : "grid-cols-1"}`}
                >
                  {cover ? (
                    <img
                      src={cover.url}
                      alt={selectedProduct?.nombre ?? ""}
                      className="h-full min-h-0 w-full rounded-[14px] object-cover"
                    />
                  ) : (
                    <div className="flex min-h-40 items-center justify-center rounded-[14px] bg-white/60 text-xs text-muted-foreground">
                      Este producto aún no tiene imagen
                    </div>
                  )}
                  {secondary.length === 1 ? (
                    <div className="flex min-h-0 flex-col gap-[5%]">
                      <img
                        src={secondary[0]!.url}
                        alt={`${selectedProduct?.nombre ?? "Producto"} foto 2`}
                        className="h-[44%] min-h-0 w-full shrink-0 rounded-[12px] object-cover"
                      />
                      <div className="flex min-h-0 flex-1 items-center justify-center rounded-[12px] bg-white/65 p-2 text-center font-display text-[clamp(11px,3vw,17px)] italic leading-snug text-[#8b7169]">
                        Un toque especial para ti
                      </div>
                    </div>
                  ) : secondary.length > 1 ? (
                    <div
                      className="grid min-h-0 gap-[5%]"
                      style={{ gridTemplateRows: `repeat(${secondary.length}, minmax(0, 1fr))` }}
                    >
                      {secondary.map((image, index) => (
                        <img
                          key={image.id}
                          src={image.url}
                          alt={`${selectedProduct?.nombre ?? "Producto"} foto ${index + 2}`}
                          className="h-full min-h-0 w-full rounded-[12px] object-cover"
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="mt-[5%] shrink-0">
                  <p className="text-[9px] uppercase tracking-[0.16em] text-[#9c8175]">
                    {selectedProduct?.linea === "LYNPHEA PRO" ? "LYNPHEA PRO" : "LYNPHEA DAILY"}
                  </p>
                  <div className="mt-1 flex items-start justify-between gap-2">
                    <h3 className="font-display text-[clamp(17px,5vw,25px)] leading-tight text-foreground">
                      {selectedProduct?.nombre}
                    </h3>
                    <p className="shrink-0 pt-1 text-[11px] text-foreground">
                      {selectedProduct && selectedProduct.precio > 0
                        ? money(selectedProduct.precio)
                        : "Consultar"}
                    </p>
                  </div>
                  <p className="mt-1 text-[8px] uppercase tracking-[0.14em] text-muted-foreground">
                    {selectedProduct?.sku}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="instagram-post-product" className="text-sm font-medium">
                    Producto
                  </label>
                  <Select value={selectedProductId} onValueChange={setSelectedProductId}>
                    <SelectTrigger id="instagram-post-product">
                      <SelectValue placeholder="Selecciona un producto" />
                    </SelectTrigger>
                    <SelectContent>
                      {products.map((product) => (
                        <SelectItem key={product.id} value={product.id}>
                          {product.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <p className="text-xs leading-relaxed text-muted-foreground">
                  La imagen tendrá formato vertical 4:5 e incluirá la portada y hasta tres fotos
                  secundarias, igual que el catálogo público.
                </p>

                {!cover && (
                  <p className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                    Agrega una imagen al producto en el catálogo antes de descargar el post.
                  </p>
                )}

                <Button
                  className="w-full gap-2"
                  disabled={!cover || isDownloading}
                  onClick={() => void handleDownload()}
                >
                  {downloading ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  Descargar imagen PNG
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2"
                  disabled={productsWithCover.length === 0 || isDownloading}
                  onClick={() => void handleDownloadAll()}
                >
                  {downloadingAll ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Archive className="h-4 w-4" />
                  )}
                  {downloadingAll
                    ? `Preparando ZIP (${batchProgress?.done ?? 0}/${batchProgress?.total ?? 0})…`
                    : `Descargar todos (${productsWithCover.length}) en ZIP`}
                </Button>
                <p className="text-center text-[11px] text-muted-foreground">
                  Los productos sin imagen de portada no se incluirán.
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
