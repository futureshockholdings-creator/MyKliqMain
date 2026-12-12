import React, { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { EmojiPickerContent } from "@/components/EmojiPickerContent";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import {
  Sparkles,
  Type,
  Smile,
  Undo2,
  RotateCcw,
  Trash2,
  Plus,
  Loader2,
} from "lucide-react";

export interface PhotoEditorState {
  filterId: string;
  brightness: number;
  contrast: number;
  layers: OverlayLayer[];
}

export interface PhotoEditorModalProps {
  open: boolean;
  imageUrl: string;
  fileName?: string;
  initialState?: PhotoEditorState;
  onClose: () => void;
  onSave: (
    editedBlob: Blob,
    fileName: string,
    editorState: PhotoEditorState
  ) => Promise<void> | void;
}

type EditorTab = "filters" | "text" | "emojis";
type TextStyleMode = "brush-outline" | "outline-3d" | "pill" | "clean";
type TextFontKey = "impact" | "sans" | "comic" | "serif";

interface FilterPreset {
  id: string;
  label: string;
  brightness: number; // multiplier, 1 = neutral
  contrast: number; // multiplier, 1 = neutral
  saturation: number; // multiplier, 1 = neutral
  sepia: number; // 0..1
  grayscale: number; // 0..1
  warmth: number; // -1..1 (positive = warm golden, negative = cool blue)
  fade: number; // 0..1 (lifts blacks)
}

const FILTER_PRESETS: FilterPreset[] = [
  { id: "original", label: "Original", brightness: 1, contrast: 1, saturation: 1, sepia: 0, grayscale: 0, warmth: 0, fade: 0 },
  { id: "vivid", label: "Vivid", brightness: 1.04, contrast: 1.16, saturation: 1.5, sepia: 0, grayscale: 0, warmth: 0.04, fade: 0 },
  { id: "warm", label: "Warm", brightness: 1.05, contrast: 1.04, saturation: 1.2, sepia: 0.25, grayscale: 0, warmth: 0.28, fade: 0 },
  { id: "cool", label: "Cool", brightness: 1.03, contrast: 1.08, saturation: 1.12, sepia: 0, grayscale: 0, warmth: -0.28, fade: 0 },
  { id: "vintage", label: "Vintage", brightness: 1.04, contrast: 0.9, saturation: 0.85, sepia: 0.48, grayscale: 0, warmth: 0.14, fade: 0.12 },
  { id: "bw", label: "B&W", brightness: 1.02, contrast: 1.24, saturation: 0, sepia: 0, grayscale: 1, warmth: 0, fade: 0 },
  { id: "dramatic", label: "Dramatic", brightness: 0.94, contrast: 1.4, saturation: 1.18, sepia: 0, grayscale: 0, warmth: -0.05, fade: 0 },
  { id: "fade", label: "Fade", brightness: 1.08, contrast: 0.82, saturation: 0.82, sepia: 0.08, grayscale: 0, warmth: 0.05, fade: 0.2 },
];

const TEXT_COLORS = [
  { hex: "#FFFFFF", label: "White" },
  { hex: "#111111", label: "Black" },
  { hex: "#FDE047", label: "Yellow" },
  { hex: "#FF2E93", label: "Pink" },
  { hex: "#22D3EE", label: "Cyan" },
  { hex: "#4ADE80", label: "Green" },
  { hex: "#FB923C", label: "Orange" },
  { hex: "#EF4444", label: "Red" },
  { hex: "#C084FC", label: "Purple" },
];

const FONT_FAMILIES: Record<TextFontKey, { label: string; css: string; weight: string }> = {
  impact: {
    label: "Bold Caps",
    css: "Impact, 'Oswald', 'Arial Black', sans-serif",
    weight: "900",
  },
  sans: {
    label: "Modern",
    css: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
    weight: "800",
  },
  comic: {
    label: "Comic",
    css: "'Comic Neue', 'Comic Sans MS', cursive",
    weight: "700",
  },
  serif: {
    label: "Classic",
    css: "Georgia, 'Times New Roman', serif",
    weight: "700",
  },
};

interface OverlayLayer {
  id: string;
  kind: "text" | "emoji";
  text: string;
  // Normalized 0..1 coordinates relative to image dimensions
  x: number;
  y: number;
  // Relative font size (% of image min dimension, e.g. 8..22)
  size: number;
  rotation: number;
  color: string;
  styleMode: TextStyleMode;
  fontKey: TextFontKey;
}

interface EditorSnapshot {
  filterId: string;
  brightness: number;
  contrast: number;
  layers: OverlayLayer[];
}

/**
 * Pixel-level color filter that works identically across all browsers,
 * including iOS Safari (which ignores CanvasRenderingContext2D.filter).
 */
function applyPixelFilter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  filterId: string,
  brightnessPct: number,
  contrastPct: number
) {
  const preset = FILTER_PRESETS.find((f) => f.id === filterId) || FILTER_PRESETS[0];
  const totalBrightness = preset.brightness * (brightnessPct / 100);
  const totalContrast = preset.contrast * (contrastPct / 100);
  const { saturation, sepia, grayscale, warmth, fade } = preset;

  const isIdentity =
    Math.abs(totalBrightness - 1) < 0.005 &&
    Math.abs(totalContrast - 1) < 0.005 &&
    Math.abs(saturation - 1) < 0.005 &&
    sepia === 0 &&
    grayscale === 0 &&
    warmth === 0 &&
    fade === 0;

  if (isIdentity) return;

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const warmR = warmth > 0 ? 1 + warmth * 0.25 : 1 + warmth * 0.12;
  const warmG = warmth > 0 ? 1 + warmth * 0.08 : 1 - warmth * 0.04;
  const warmB = warmth > 0 ? 1 - warmth * 0.22 : 1 - warmth * 0.28;
  const fadeLift = fade * 38;
  const fadeScale = 1 - fade * 0.16;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // Brightness
    if (totalBrightness !== 1) {
      r *= totalBrightness;
      g *= totalBrightness;
      b *= totalBrightness;
    }

    // Contrast around midpoint 128
    if (totalContrast !== 1) {
      r = (r - 128) * totalContrast + 128;
      g = (g - 128) * totalContrast + 128;
      b = (b - 128) * totalContrast + 128;
    }

    // Warm / Cool tint
    if (warmth !== 0) {
      r *= warmR;
      g *= warmG;
      b *= warmB;
    }

    // Saturation & Grayscale
    if (grayscale > 0 || saturation !== 1) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = grayscale > 0 ? 1 - grayscale : saturation;
      r = lum + (r - lum) * sat;
      g = lum + (g - lum) * sat;
      b = lum + (b - lum) * sat;
    }

    // Sepia blend
    if (sepia > 0) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      r = r * (1 - sepia) + sr * sepia;
      g = g * (1 - sepia) + sg * sepia;
      b = b * (1 - sepia) + sb * sepia;
    }

    // Fade (lift blacks)
    if (fade > 0) {
      r = r * fadeScale + fadeLift;
      g = g * fadeScale + fadeLift;
      b = b * fadeScale + fadeLift;
    }

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imageData, 0, 0);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawBrushHighlight(
  ctx: CanvasRenderingContext2D,
  boxW: number,
  boxH: number,
  bgColor: string
) {
  ctx.save();
  // Soft layered brush-stroke streaks matching the TikTok/IG painted highlighter look
  ctx.fillStyle = bgColor;
  ctx.globalAlpha = 0.88;
  drawRoundedRect(ctx, -boxW / 2 - 14, -boxH / 2 - 8, boxW + 28, boxH + 16, 14);
  ctx.fill();

  ctx.globalAlpha = 0.55;
  drawRoundedRect(ctx, -boxW / 2 - 26, -boxH / 2 - 2, boxW + 52, boxH * 0.65, 10);
  ctx.fill();

  ctx.globalAlpha = 0.45;
  drawRoundedRect(ctx, -boxW / 2 - 20, -boxH / 2 + boxH * 0.3, boxW + 40, boxH * 0.62, 10);
  ctx.fill();
  ctx.restore();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split("\n");
  const result: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let currentLine = "";
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        result.push(currentLine);
        currentLine = "";
      }

      // If a single word is wider than maxWidth, break it across lines so it never overflows
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = "";
        for (const char of Array.from(word)) {
          const nextChunk = chunk + char;
          if (chunk && ctx.measureText(nextChunk).width > maxWidth) {
            result.push(chunk);
            chunk = char;
          } else {
            chunk = nextChunk;
          }
        }
        currentLine = chunk;
      } else {
        currentLine = word;
      }
    }

    if (currentLine) {
      result.push(currentLine);
    }
  }

  return result;
}

function renderSceneToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  filterId: string,
  brightness: number,
  contrast: number,
  layers: OverlayLayer[],
  selectedId: string | null,
  showSelectionRing: boolean
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const minDim = Math.min(w, h);

  ctx.clearRect(0, 0, w, h);

  // Draw photo and apply cross-browser pixel filter (works on iOS Safari too)
  ctx.drawImage(img, 0, 0, w, h);
  applyPixelFilter(ctx, w, h, filterId, brightness, contrast);

  // Draw text & emoji layers
  for (const layer of layers) {
    const px = layer.x * w;
    const py = layer.y * h;
    const fontSize = Math.max(14, (layer.size / 100) * minDim);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    let boxW = fontSize * 1.4;
    let boxH = fontSize * 1.4;

    if (layer.kind === "emoji") {
      ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillText(layer.text, 0, 0);
      boxW = fontSize * 1.25;
      boxH = fontSize * 1.25;
    } else {
      const fontMeta = FONT_FAMILIES[layer.fontKey] || FONT_FAMILIES.impact;
      const displayText = layer.fontKey === "impact" ? layer.text.toUpperCase() : layer.text;

      ctx.font = `${fontMeta.weight} ${fontSize}px ${fontMeta.css}`;
      const maxTextWidth = Math.max(fontSize * 2, w * 0.86 - fontSize * 0.6);
      const lines = wrapCanvasText(ctx, displayText, maxTextWidth);
      if (lines.length === 0) {
        ctx.restore();
        continue;
      }

      const lineHeight = fontSize * 1.16;
      const widths = lines.map((l) => ctx.measureText(l).width);
      const maxLineW = Math.max(...widths, fontSize);
      const totalH = lines.length * lineHeight;
      boxW = maxLineW + fontSize * 0.45;
      boxH = totalH + fontSize * 0.25;

      const isDarkText = layer.color.toUpperCase() === "#111111";
      const outlineColor = isDarkText ? "#FFFFFF" : "#000000";
      const highlightBg = isDarkText ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.9)";
      const pillBg = isDarkText ? "#FFFFFF" : "#111111";

      if (layer.styleMode === "brush-outline") {
        drawBrushHighlight(ctx, maxLineW + fontSize * 0.25, totalH + fontSize * 0.12, highlightBg);
      } else if (layer.styleMode === "pill") {
        ctx.fillStyle = pillBg;
        drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, fontSize * 0.28);
        ctx.fill();
      }

      lines.forEach((line, idx) => {
        const yOffset = (idx - (lines.length - 1) / 2) * lineHeight;

        if (layer.styleMode === "brush-outline" || layer.styleMode === "outline-3d") {
          // 3D offset hard shadow
          ctx.lineJoin = "round";
          ctx.lineWidth = Math.max(4, fontSize * 0.16);
          ctx.strokeStyle = outlineColor;
          ctx.fillStyle = outlineColor;
          ctx.strokeText(line, fontSize * 0.06, yOffset + fontSize * 0.08);
          ctx.fillText(line, fontSize * 0.06, yOffset + fontSize * 0.08);

          // Main outline
          ctx.strokeStyle = outlineColor;
          ctx.lineWidth = Math.max(4, fontSize * 0.15);
          ctx.strokeText(line, 0, yOffset);

          // Main fill
          ctx.fillStyle = layer.color;
          ctx.fillText(line, 0, yOffset);
        } else if (layer.styleMode === "pill") {
          ctx.fillStyle = layer.color;
          ctx.fillText(line, 0, yOffset);
        } else {
          // Clean drop shadow text
          ctx.save();
          ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
          ctx.shadowBlur = Math.max(6, fontSize * 0.22);
          ctx.shadowOffsetY = Math.max(2, fontSize * 0.06);
          ctx.fillStyle = layer.color;
          ctx.fillText(line, 0, yOffset);
          ctx.restore();
        }
      });
    }

    if (showSelectionRing && layer.id === selectedId) {
      ctx.strokeStyle = "#FDE047";
      ctx.lineWidth = Math.max(2, minDim * 0.004);
      ctx.setLineDash([8, 6]);
      drawRoundedRect(ctx, -boxW / 2 - 10, -boxH / 2 - 10, boxW + 20, boxH + 20, 12);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }
}

export function PhotoEditorModal({
  open,
  imageUrl,
  fileName = "edited-photo.jpg",
  initialState,
  onClose,
  onSave,
}: PhotoEditorModalProps) {
  useUiLanguage();

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const draggingLayerRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [imageReady, setImageReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [activeTab, setActiveTab] = useState<EditorTab>("filters");
  const [isSaving, setIsSaving] = useState(false);

  const [filterId, setFilterId] = useState("original");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [layers, setLayers] = useState<OverlayLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [history, setHistory] = useState<EditorSnapshot[]>([]);

  // Draft controls for adding new text
  const [draftText, setDraftText] = useState("");
  const [draftColor, setDraftColor] = useState("#FFFFFF");
  const [draftStyle, setDraftStyle] = useState<TextStyleMode>("brush-outline");
  const [draftFont, setDraftFont] = useState<TextFontKey>("impact");

  // Track mobile virtual keyboard via visualViewport so the live photo stays visible while typing
  const [keyboardViewport, setKeyboardViewport] = useState<{
    height: number;
    offsetTop: number;
  } | null>(null);
  const [isInputFocused, setIsInputFocused] = useState(false);

  useEffect(() => {
    if (!open) {
      setKeyboardViewport(null);
      setIsInputFocused(false);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;

    const updateViewport = () => {
      const keyboardLikelyOpen = vv.height < window.innerHeight * 0.8;
      if (keyboardLikelyOpen) {
        setKeyboardViewport({
          height: Math.round(vv.height),
          offsetTop: Math.round(vv.offsetTop),
        });
      } else {
        setKeyboardViewport(null);
      }
    };

    updateViewport();
    vv.addEventListener("resize", updateViewport);
    vv.addEventListener("scroll", updateViewport);
    return () => {
      vv.removeEventListener("resize", updateViewport);
      vv.removeEventListener("scroll", updateViewport);
    };
  }, [open]);

  const isCompactKeyboard = Boolean(keyboardViewport) || isInputFocused;
  const compactCanvasMaxHeight = keyboardViewport
    ? Math.max(120, Math.min(220, Math.round(keyboardViewport.height * 0.4)))
    : 185;

  // Load image whenever modal opens with a new imageUrl (preserving prior edits if re-opening)
  useEffect(() => {
    if (!open || !imageUrl) return;
    setImageReady(false);
    setLoadError(false);
    setFilterId(initialState?.filterId ?? "original");
    setBrightness(initialState?.brightness ?? 100);
    setContrast(initialState?.contrast ?? 100);
    setLayers(initialState?.layers ? initialState.layers.map((l) => ({ ...l })) : []);
    setSelectedLayerId(null);
    setHistory([]);
    setDraftText("");
    setActiveTab("filters");

    const img = new Image();
    if (!imageUrl.startsWith("blob:") && !imageUrl.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      loadedImageRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      loadedImageRef.current = null;
      setLoadError(true);
    };
    img.src = imageUrl;
  }, [open, imageUrl]);

  // Redraw preview canvas on every edit
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img || !imageReady) return;

    const maxPreviewEdge = 960;
    const scale = Math.min(1, maxPreviewEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    renderSceneToCanvas(
      canvas,
      img,
      filterId,
      brightness,
      contrast,
      layers,
      selectedLayerId,
      true
    );
  }, [imageReady, filterId, brightness, contrast, layers, selectedLayerId]);

  const pushHistory = () => {
    setHistory((prev) => [
      ...prev.slice(-19),
      { filterId, brightness, contrast, layers: layers.map((l) => ({ ...l })) },
    ]);
  };

  const handleUndo = () => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFilterId(last.filterId);
      setBrightness(last.brightness);
      setContrast(last.contrast);
      setLayers(last.layers);
      setSelectedLayerId(null);
      setDraftText("");
      return prev.slice(0, -1);
    });
  };

  const handleReset = () => {
    pushHistory();
    setFilterId("original");
    setBrightness(100);
    setContrast(100);
    setLayers([]);
    setSelectedLayerId(null);
    setDraftText("");
  };

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) || null;

  // Live-update text directly on the photo as the user types
  const handleLiveTextChange = (nextValue: string) => {
    if (selectedLayer?.kind === "text") {
      setDraftText("");
      if (nextValue.length === 0) {
        setLayers((prev) => prev.filter((l) => l.id !== selectedLayer.id));
        setSelectedLayerId(null);
      } else {
        setLayers((prev) =>
          prev.map((l) => (l.id === selectedLayer.id ? { ...l, text: nextValue } : l))
        );
      }
      return;
    }

    if (nextValue.trim().length > 0) {
      pushHistory();
      const textCount = layers.filter((l) => l.kind === "text").length;
      const newLayer: OverlayLayer = {
        id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: "text",
        text: nextValue,
        x: 0.5,
        y: 0.28 + (textCount % 3) * 0.18,
        size: 11,
        rotation: 0,
        color: draftColor,
        styleMode: draftStyle,
        fontKey: draftFont,
      };
      setLayers((prev) => [...prev, newLayer]);
      setSelectedLayerId(newLayer.id);
      setDraftText("");
      return;
    }

    setDraftText(nextValue);
  };

  // Start a brand-new text caption layer
  const handleStartNewTextLayer = () => {
    setSelectedLayerId(null);
    setDraftText("");
  };

  const handleAddEmoji = (emoji: string) => {
    pushHistory();
    const newLayer: OverlayLayer = {
      id: `emo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: "emoji",
      text: emoji,
      x: 0.5 + ((layers.length % 3) - 1) * 0.12,
      y: 0.5 + ((layers.length % 2) * 0.1 - 0.05),
      size: 15,
      rotation: 0,
      color: "#FFFFFF",
      styleMode: "clean",
      fontKey: "sans",
    };
    setLayers((prev) => [...prev, newLayer]);
    setSelectedLayerId(newLayer.id);
  };

  const updateSelectedLayer = (patch: Partial<OverlayLayer>) => {
    if (!selectedLayerId) return;
    setLayers((prev) =>
      prev.map((l) => (l.id === selectedLayerId ? { ...l, ...patch } : l))
    );
  };

  const deleteSelectedLayer = () => {
    if (!selectedLayerId) return;
    pushHistory();
    setLayers((prev) => prev.filter((l) => l.id !== selectedLayerId));
    setSelectedLayerId(null);
    setDraftText("");
  };

  // Pointer drag handling for moving text/emoji layers smoothly on mobile & desktop
  const getNormalizedCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return { nx: 0.5, ny: 0.5 };
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    return {
      nx: Math.max(0.05, Math.min(0.95, nx)),
      ny: Math.max(0.05, Math.min(0.95, ny)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (layers.length === 0) return;
    const { nx, ny } = getNormalizedCoords(e);

    // Hit-test topmost layer first
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      const hitRadiusX = layer.kind === "text" ? 0.4 : 0.14;
      const hitRadiusY = layer.kind === "text" ? 0.18 : 0.14;
      if (
        Math.abs(nx - layer.x) <= hitRadiusX &&
        Math.abs(ny - layer.y) <= hitRadiusY
      ) {
        pushHistory();
        setSelectedLayerId(layer.id);
        draggingLayerRef.current = {
          id: layer.id,
          offsetX: nx - layer.x,
          offsetY: ny - layer.y,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }
    setSelectedLayerId(null);
    setDraftText("");
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingLayerRef.current;
    if (!drag) return;
    const { nx, ny } = getNormalizedCoords(e);
    const nextX = Math.max(0.06, Math.min(0.94, nx - drag.offsetX));
    const nextY = Math.max(0.06, Math.min(0.94, ny - drag.offsetY));
    setLayers((prev) =>
      prev.map((l) => (l.id === drag.id ? { ...l, x: nextX, y: nextY } : l))
    );
  };

  const handlePointerUp = () => {
    draggingLayerRef.current = null;
  };

  const handleApplyAndSave = async () => {
    const img = loadedImageRef.current;
    if (!img || isSaving) return;

    setIsSaving(true);
    try {
      // Export at crisp high resolution (up to 1600px on long edge)
      const maxExportEdge = 1600;
      const scale = Math.min(1, maxExportEdge / Math.max(img.naturalWidth, img.naturalHeight));
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      exportCanvas.height = Math.max(1, Math.round(img.naturalHeight * scale));

      renderSceneToCanvas(
        exportCanvas,
        img,
        filterId,
        brightness,
        contrast,
        layers,
        null,
        false
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        exportCanvas.toBlob((b) => resolve(b), "image/jpeg", 0.92)
      );
      if (!blob) {
        throw new Error("Could not export edited photo");
      }

      const baseName = fileName.replace(/\.[^/.]+$/, "") || "photo";
      const savedState: PhotoEditorState = {
        filterId,
        brightness,
        contrast,
        layers: layers.map((l) => ({ ...l })),
      };
      await onSave(blob, `${baseName}-edited.jpg`, savedState);
      onClose();
    } catch (error) {
      console.error("[PhotoEditor] Failed to export photo:", error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open}>
      <DialogContent
        className="sm:max-w-2xl bg-card text-card-foreground border-border p-3 sm:p-5 max-h-[92dvh] flex flex-col gap-2.5 sm:gap-3 overflow-hidden"
        style={
          keyboardViewport
            ? {
                top: `${keyboardViewport.offsetTop + 8}px`,
                transform: "translateX(-50%)",
                height: `${Math.max(280, keyboardViewport.height - 16)}px`,
                maxHeight: `${Math.max(280, keyboardViewport.height - 16)}px`,
              }
            : undefined
        }
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0 pb-0.5">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="text-foreground text-base sm:text-lg font-bold">
              {uiText("Edit Photo")}
            </DialogTitle>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUndo}
                disabled={history.length === 0 || isSaving}
                className="h-8 px-2.5 text-xs"
                data-testid="button-editor-undo"
              >
                <Undo2 className="w-3.5 h-3.5 mr-1" />
                {uiText("Undo")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                disabled={
                  (filterId === "original" &&
                    brightness === 100 &&
                    contrast === 100 &&
                    layers.length === 0) ||
                  isSaving
                }
                className="h-8 px-2.5 text-xs"
                data-testid="button-editor-reset"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1" />
                {uiText("Reset")}
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Pinned Live Canvas Stage — always stays visible above the mobile keyboard */}
        <div
          className={`relative shrink-0 w-full rounded-xl bg-black/95 overflow-hidden flex items-center justify-center ${
            isCompactKeyboard ? "min-h-[110px]" : "min-h-[220px] max-h-[40dvh]"
          }`}
          style={isCompactKeyboard ? { maxHeight: `${compactCanvasMaxHeight}px` } : undefined}
        >
          {loadError ? (
            <p className="text-sm text-white px-4 py-10 text-center">
              {uiText("Could not load this photo for editing.")}
            </p>
          ) : !imageReady ? (
            <div className="flex items-center gap-2 text-white text-sm py-12">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{uiText("Loading photo...")}</span>
            </div>
          ) : (
            <canvas
              ref={previewCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`max-w-full w-auto h-auto object-contain touch-none cursor-grab active:cursor-grabbing ${
                isCompactKeyboard ? "" : "max-h-[40dvh]"
              }`}
              style={isCompactKeyboard ? { maxHeight: `${compactCanvasMaxHeight}px` } : undefined}
              data-testid="photo-editor-canvas"
            />
          )}
        </div>

        {/* Pinned Live Caption Input right below the photo when on the Text tab */}
        {activeTab === "text" && (
          <div className="flex gap-2 shrink-0">
            <Input
              value={selectedLayer?.kind === "text" ? selectedLayer.text : draftText}
              onChange={(e) => handleLiveTextChange(e.target.value)}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleStartNewTextLayer();
                }
              }}
              placeholder={uiText("Type caption — appears live on photo...")}
              className="flex-1 bg-white text-black border-gray-300 placeholder:text-gray-500 h-9 sm:h-10"
              data-testid="input-photo-text"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleStartNewTextLayer}
              disabled={selectedLayer?.kind !== "text"}
              className="shrink-0 h-9 sm:h-10"
              data-testid="button-add-photo-text"
            >
              <Plus className="w-4 h-4 mr-1" />
              {uiText("New")}
            </Button>
          </div>
        )}

        {/* Scrollable Controls Area — scrolls independently without hiding the photo */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 sm:space-y-3 pr-0.5">
        {layers.length > 0 && !isCompactKeyboard && (
          <p className="text-xs text-muted-foreground text-center">
            {uiText("Drag any text or emoji on the photo to move it. Tap to resize or delete.")}
          </p>
        )}

        {/* Tool Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => setActiveTab("filters")}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-bold transition-colors ${
              activeTab === "filters"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-foreground hover:bg-card/60"
            }`}
            data-testid="tab-editor-filters"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {uiText("Filters")}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("text")}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-bold transition-colors ${
              activeTab === "text"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-foreground hover:bg-card/60"
            }`}
            data-testid="tab-editor-text"
          >
            <Type className="w-3.5 h-3.5" />
            {uiText("Text")}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("emojis")}
            className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-bold transition-colors ${
              activeTab === "emojis"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-foreground hover:bg-card/60"
            }`}
            data-testid="tab-editor-emojis"
          >
            <Smile className="w-3.5 h-3.5" />
            {uiText("Emojis")}
          </button>
        </div>

        {/* Selected Layer Quick Controls */}
        {selectedLayer && (
          <div className="rounded-lg border border-border bg-muted/70 p-2.5 sm:p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {selectedLayer.kind === "text"
                  ? uiText("Selected Text")
                  : uiText("Selected Emoji")}
              </span>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={deleteSelectedLayer}
                className="h-7 px-2.5 text-xs"
                data-testid="button-delete-layer"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                {uiText("Remove")}
              </Button>
            </div>

            {selectedLayer.kind === "text" && activeTab !== "text" && (
              <Input
                value={selectedLayer.text}
                onChange={(e) => updateSelectedLayer({ text: e.target.value })}
                onFocus={() => setIsInputFocused(true)}
                onBlur={() => setIsInputFocused(false)}
                className="bg-white text-black border-gray-300 text-sm h-9"
                placeholder={uiText("Edit text...")}
              />
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{uiText("Size")}</span>
                  <span>{selectedLayer.size}%</span>
                </div>
                <Slider
                  value={[selectedLayer.size]}
                  min={5}
                  max={26}
                  step={1}
                  onValueChange={([v]) => updateSelectedLayer({ size: v })}
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{uiText("Tilt")}</span>
                  <span>{selectedLayer.rotation}°</span>
                </div>
                <Slider
                  value={[selectedLayer.rotation]}
                  min={-45}
                  max={45}
                  step={1}
                  onValueChange={([v]) => updateSelectedLayer({ rotation: v })}
                />
              </div>
            </div>
          </div>
        )}

        {/* Tab 1: Filters */}
        {activeTab === "filters" && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5">
              {FILTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    pushHistory();
                    setFilterId(preset.id);
                  }}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                    filterId === preset.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-card-foreground hover:bg-muted"
                  }`}
                  data-testid={`filter-${preset.id}`}
                >
                  {uiText(preset.label)}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4 pt-1">
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{uiText("Brightness")}</span>
                  <span>{brightness}%</span>
                </div>
                <Slider
                  value={[brightness]}
                  min={60}
                  max={140}
                  step={2}
                  onValueChange={([v]) => setBrightness(v)}
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{uiText("Contrast")}</span>
                  <span>{contrast}%</span>
                </div>
                <Slider
                  value={[contrast]}
                  min={60}
                  max={150}
                  step={2}
                  onValueChange={([v]) => setContrast(v)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Stylized Text (live input is pinned directly below the photo above) */}
        {activeTab === "text" && (
          <div className="space-y-3">
            {/* Text Style Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: "brush-outline", label: "Highlight + Outline" },
                  { id: "outline-3d", label: "3D Outline" },
                  { id: "pill", label: "Solid Box" },
                  { id: "clean", label: "Clean Shadow" },
                ] as { id: TextStyleMode; label: string }[]
              ).map((s) => {
                const isActive = (selectedLayer?.kind === "text" ? selectedLayer.styleMode : draftStyle) === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setDraftStyle(s.id);
                      if (selectedLayer?.kind === "text") {
                        pushHistory();
                        updateSelectedLayer({ styleMode: s.id });
                      }
                    }}
                    className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-card-foreground hover:bg-muted"
                    }`}
                  >
                    {uiText(s.label)}
                  </button>
                );
              })}
            </div>

            {/* Font Picker */}
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(FONT_FAMILIES) as TextFontKey[]).map((key) => {
                const isActive = (selectedLayer?.kind === "text" ? selectedLayer.fontKey : draftFont) === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setDraftFont(key);
                      if (selectedLayer?.kind === "text") {
                        pushHistory();
                        updateSelectedLayer({ fontKey: key });
                      }
                    }}
                    className={`rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-card-foreground hover:bg-muted"
                    }`}
                  >
                    {uiText(FONT_FAMILIES[key].label)}
                  </button>
                );
              })}
            </div>

            {/* Color Swatches */}
            <div className="flex flex-wrap items-center gap-2">
              {TEXT_COLORS.map((c) => {
                const isActive = (selectedLayer?.kind === "text" ? selectedLayer.color : draftColor) === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    aria-label={c.label}
                    onClick={() => {
                      setDraftColor(c.hex);
                      if (selectedLayer?.kind === "text") {
                        pushHistory();
                        updateSelectedLayer({ color: c.hex });
                      }
                    }}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      isActive ? "scale-110 ring-2 ring-primary ring-offset-1 border-black" : "border-gray-400"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Emojis (reuses MyKliq's organized emoji grid) */}
        {activeTab === "emojis" && (
          <div className="rounded-lg border border-border bg-card text-card-foreground">
            <EmojiPickerContent
              onSelect={handleAddEmoji}
              testIdPrefix="photo-editor-emoji"
            />
          </div>
        )}
        </div>

        {/* Footer Actions */}
        <div
          className={`shrink-0 flex gap-2 sm:justify-end pt-2 border-t border-border ${
            isCompactKeyboard ? "flex-row" : "flex-col-reverse sm:flex-row"
          }`}
        >
          <Button
            type="button"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            disabled={isSaving}
            className={isCompactKeyboard ? "flex-1 sm:flex-none h-9" : "w-full sm:w-auto"}
            data-testid="button-editor-cancel"
          >
            {uiText("Cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleApplyAndSave}
            disabled={!imageReady || isSaving}
            className={`bg-green-700 hover:bg-green-800 text-white font-bold ${
              isCompactKeyboard ? "flex-1 sm:flex-none h-9" : "w-full sm:w-auto"
            }`}
            data-testid="button-editor-apply"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                {uiText("Saving...")}
              </>
            ) : (
              uiText("Apply Edit")
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
