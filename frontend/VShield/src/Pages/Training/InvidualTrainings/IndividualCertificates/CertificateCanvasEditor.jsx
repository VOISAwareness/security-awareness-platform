import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlignCenter,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalJustifyCenter,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowUp,
  Award,
  Baseline,
  Bold,
  BringToFront,
  ChevronDown,
  Code,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Grid,
  Group,
  Image as ImageIcon,
  ImageUp,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Keyboard,
  Layers,
  Link as LinkIcon,
  List as ListIcon,
  ListOrdered,
  Maximize2,
  Menu,
  Minimize2,
  Pipette,
  RemoveFormatting,
  RotateCcw,
  RotateCw,
  SendToBack,
  Shapes,
  SlidersHorizontal,
  Square,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Ungroup,
  Unlink,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";

import HtmlCodeEditor from "../../../../GlobalComponents/HtmlCodeEditor";
import Toast from "../../../../GlobalComponents/Toast";
import { ScaledCertificateFrame } from "../../components/shared/ScaledCertificateFrame";
import { api } from "../../../../services/api";
import {
  DRAG_START_PX,
  GROUP_CLASS,
  ITEM_CLASS,
  SNAP_PX,
  alignRects,
  distributeRects,
  emptyPageHtml,
  isLaidOut,
  layerItems,
  layoutPageHtml,
  moveLayers,
  pageOf,
  readRect,
  rectsIntersect,
  renumberLayers,
  resizeRect,
  scaleIntoGroup,
  snapLines,
  snapRect,
  unionRects,
  writeRect,
} from "../../../../services/canvasLayout";
import {
  FONT_SIZES_PX,
  cleanPastedHtml,
  firstFontFamily,
  fontSizePx,
  fromUnit,
  plainTextToHtml,
  toUnit,
} from "../../../../services/canvasText";
import {
  CERT_FX_PARAMETERS,
  CERT_INNER_HEIGHT,
  CERT_INNER_WIDTH,
  CERT_OUTER_HEIGHT,
  CERT_OUTER_WIDTH,
  DEFAULT_CERT_PAGE_HTML,
  buildCertificateHtml,
  clampToCertificate,
  fitCertificateScale,
  normalizeLinkUrl,
  parseCertificateHtml,
  previewCertificateHtml,
  stripEditorAttributes,
} from "../../../../services/certificateLayout";
import { exportCertificateAsPdf } from "../../../../services/certificateExport";
import { canRedo, canUndo, moveTo, newHistory, recordStep } from "../../../../services/pageHistory";
import {
  classifyPicture,
  dataUrlToBlob,
  embeddedPictures,
  findPictures,
  missingPictures,
  pictureFileProblem,
  picturesLabel,
  replacePicture,
} from "../../../../services/pictures";

const CANVAS_GUTTER_PX = 16;
const CERTIFICATE_TEXT_STYLE = {
  fontFamily: "'Segoe UI', Calibri, Arial, sans-serif",
  fontSize: "14px",
  lineHeight: "normal",
};

const PRESET_COLORS = [
  "#E60000",
  "#0F172A",
  "#FFFFFF",
  "#2563EB",
  "#16A34A",
  "#D97706",
  "#9333EA",
  "#475569",
  "#F1F5F9",
  "#FEF2F2",
];

const SHADOW_PRESETS = [
  { label: "None", value: "none" },
  { label: "Soft", value: "0 2px 8px rgba(0, 0, 0, 0.12)" },
  { label: "Medium", value: "0 4px 16px rgba(0, 0, 0, 0.2)" },
  { label: "Deep", value: "0 10px 25px -5px rgba(0, 0, 0, 0.35)" },
  { label: "Glow Red", value: "0 0 16px rgba(230, 0, 0, 0.45)" },
];

const BORDER_WIDTHS = ["0px", "1px", "2px", "3px", "4px"];
const BORDER_STYLES = ["solid", "dashed", "dotted", "none"];

const SHAPE_PRESETS = [
  { id: "rect", label: "Rectangle" },
  { id: "rounded", label: "Rounded Box" },
  { id: "circle", label: "Circle / Seal" },
  { id: "ellipse", label: "Pill / Badge" },
  { id: "divider", label: "Divider Line" },
  { id: "card", label: "Ribbon Card" },
];

const FONT_OPTIONS = [
  { label: "Segoe UI", value: "'Segoe UI', Arial, sans-serif" },
  { label: "Vodafone ExB", value: "'Vodafone ExB', 'Montserrat', Arial, sans-serif" },
  { label: "Inter", value: "'Inter', sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times", value: "'Times New Roman', serif" },
  { label: "Mono Tech", value: "'JetBrains Mono', monospace" },
];

const EMPTY_HTML_VALUES = new Set(["", "<br>", "<div><br></div>", "<p><br></p>"]);
const ITEM_COPY_MARK = "data-vshield-cert-copy";
const CERT_TOKEN_RE = /(\{\{\s*(?:userName|completionDate|certificateId|trainingPathName)\s*\}\})/g;

let uidSeq = 0;
const nextUid = (prefix) => `${prefix}-${++uidSeq}`;

const styleTargetOf = (el) =>
  el?.getAttribute?.("data-type") === "button" ? el.querySelector("a") || el : el;

const setAnchorProperties = (anchor, href, newTab, text) => {
  anchor.setAttribute("href", href);
  if (newTab) {
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  } else {
    anchor.removeAttribute("target");
    anchor.removeAttribute("rel");
  }
  if (text) anchor.textContent = text;
};

const calculateAspectRatio = (width, height) => {
  if (!width || !height) return "1:1";
  const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(Math.round(width), Math.round(height));
  return `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;
};

/**
 * Mark flowing HTML blocks (e.g. legacy certificates) as .vshield-canvas-item
 * elements without adding phishing actions or onclick traps.
 */
const componentizeCertificateHtml = (htmlString) => {
  if (!htmlString || EMPTY_HTML_VALUES.has(htmlString.trim().toLowerCase())) return htmlString;
  try {
    const doc = new DOMParser().parseFromString(htmlString, "text/html");
    const body = doc.body;
    if (!body || !body.children.length) return htmlString;

    const markElement = (el, type) => {
      if (!el || el.nodeType !== 1) return;
      el.classList.add(ITEM_CLASS);
      if (!el.getAttribute("data-type")) el.setAttribute("data-type", type);
      if (!el.style.position || el.style.position === "static") el.style.position = "relative";
      if (!el.style.boxShadow) el.style.boxShadow = "none";
    };

    // Highlight bare {{...}} certificate tokens inside text nodes with .vshield-fx
    const wrapTokens = (root) => {
      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let n;
      while ((n = walker.nextNode())) {
        const parent = n.parentElement;
        if (!parent || parent.closest(".vshield-fx") || ["SCRIPT", "STYLE"].includes(parent.tagName)) continue;
        if (CERT_TOKEN_RE.test(n.textContent || "")) nodes.push(n);
        CERT_TOKEN_RE.lastIndex = 0;
      }
      nodes.forEach((textNode) => {
        const parts = String(textNode.textContent || "").split(CERT_TOKEN_RE);
        if (parts.length <= 1) return;
        const frag = doc.createDocumentFragment();
        parts.forEach((part, idx) => {
          if (!part) return;
          if (idx % 2 === 1) {
            const span = doc.createElement("span");
            span.className = "vshield-fx";
            span.textContent = part.replace(/\s+/g, "");
            frag.appendChild(span);
          } else {
            frag.appendChild(doc.createTextNode(part));
          }
        });
        textNode.replaceWith(frag);
      });
    };
    wrapTokens(body);

    body.querySelectorAll("a").forEach((a) => {
      const parent = a.parentElement;
      const isButtonLike =
        Boolean(a.style.backgroundColor || a.style.padding || a.style.display === "inline-block") ||
        (parent && parent.children.length === 1 && parent.tagName === "DIV" && (parent.style.textAlign === "center" || parent.style.margin));
      if (isButtonLike) {
        if (parent && parent !== body && parent.children.length === 1 && parent.tagName === "DIV") {
          markElement(parent, "button");
          parent.classList.add("vshield-custom-btn");
        } else {
          markElement(a, "button");
          a.classList.add("vshield-custom-btn");
        }
      }
    });

    body.querySelectorAll("img").forEach((img) => {
      const parent = img.parentElement;
      if (parent && parent !== body && parent.children.length === 1 && parent.tagName === "DIV") {
        markElement(parent, "image");
      } else {
        markElement(img, "image");
      }
    });

    body.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((h) => markElement(h, "text"));
    body.querySelectorAll("p, blockquote").forEach((p) => {
      if (!p.querySelector(`.${ITEM_CLASS}`)) markElement(p, "text");
    });

    body.querySelectorAll("div, header, footer, section, table, td").forEach((d) => {
      if (d.classList.contains(ITEM_CLASS) || d === body) return;
      const bg = d.style.backgroundColor;
      const hasBg = bg && bg !== "transparent" && bg !== "inherit";
      const hasBorder = d.style.border || d.style.borderLeft || d.style.borderTop || d.style.borderBottom || d.style.borderRight;
      if ((d.style.maxWidth || d.style.width === "100%") && d.children.length > 1) {
        markElement(d, "card");
      } else if (hasBg || hasBorder) {
        markElement(d, "element");
      }
    });

    const topChild = body.firstElementChild;
    if (topChild && !topChild.classList.contains(ITEM_CLASS)) {
      markElement(topChild, "card");
    }

    return body.innerHTML;
  } catch (err) {
    console.warn("Could not componentize certificate HTML:", err);
    return htmlString;
  }
};

const normalizeCertPageMarkup = (html) => {
  const holder = document.createElement("div");
  holder.innerHTML = stripEditorAttributes(html);
  const page = pageOf(holder);
  if (!page) return html;
  page.setAttribute("data-page-width", String(CERT_INNER_WIDTH));
  page.setAttribute("data-min-height", String(CERT_INNER_HEIGHT));
  page.style.width = `${CERT_INNER_WIDTH}px`;
  page.style.height = `${CERT_INNER_HEIGHT}px`;
  page.style.overflow = "hidden";
  page.style.position = "relative";
  page.style.margin = "0px auto";
  page.style.boxSizing = "border-box";
  // Repair legacy shapes whose border-width/color was saved without an explicit border-style
  page.querySelectorAll(`.${ITEM_CLASS}`).forEach((el) => {
    const hasNonZeroWidth = el.style.borderWidth && el.style.borderWidth !== "0px";
    const hasBorderColor = Boolean(el.style.borderColor);
    const hasShorthand = Boolean(el.style.border);
    if ((hasNonZeroWidth || hasBorderColor) && !el.style.borderStyle && !hasShorthand) {
      el.style.borderStyle = "solid";
      if (!el.style.borderWidth) el.style.borderWidth = "2px";
    }
  });
  return holder.innerHTML;
};

const ensureCertificatePageHtml = (html) => {
  const raw = String(html || "").trim();
  if (!raw || EMPTY_HTML_VALUES.has(raw.toLowerCase())) {
    return emptyPageHtml(CERT_INNER_WIDTH, CERT_INNER_HEIGHT);
  }
  if (isLaidOut(raw)) {
    return normalizeCertPageMarkup(raw);
  }
  const marked = raw.includes(ITEM_CLASS) ? raw : componentizeCertificateHtml(raw);
  const laidOut = layoutPageHtml(marked, {
    width: CERT_INNER_WIDTH,
    minHeight: CERT_INNER_HEIGHT,
    textStyle: CERTIFICATE_TEXT_STYLE,
  });
  return normalizeCertPageMarkup(laidOut);
};

const resolveInitialCertificate = (initialHtml) => {
  const hasInitial = Boolean(String(initialHtml || "").trim());
  if (!hasInitial) {
    return {
      pageHtml: DEFAULT_CERT_PAGE_HTML,
      bgColor: "#ffffff",
      bgImage: "",
    };
  }
  const parsed = parseCertificateHtml(initialHtml);
  return {
    pageHtml: ensureCertificatePageHtml(parsed.bodyHtml),
    bgColor: parsed.bgColor || "#ffffff",
    bgImage: parsed.bgImage || "",
  };
};

export const CertificateCanvasEditor = ({
  initialHtml = "",
  onChange,
  onSave,
  saveDisabled = false,
  saveLabel = "SAVE TEMPLATE",
  onCloseRequest,
  disabled = false,
}) => {
  const [initialData] = useState(() => resolveInitialCertificate(initialHtml));

  const editorRef = useRef(null);
  const workspaceRef = useRef(null);
  const scrollerRef = useRef(null);
  const imageInputRef = useRef(null);
  const bgImageInputRef = useRef(null);
  const replaceInputRef = useRef(null);
  const replaceTargetRef = useRef(null);
  const savedSelectionRef = useRef(null);
  const internalHtmlRef = useRef(initialData.pageHtml);
  const historyRef = useRef(newHistory(initialData.pageHtml));
  const typingRef = useRef(false);
  const editingRef = useRef(null);
  const swallowClickRef = useRef(false);
  const toOverlayRef = useRef(null);
  const tidyPageRef = useRef(null);
  const pasteCountRef = useRef(0);
  const itemClipboardRef = useRef(null);
  const movedPicturesRef = useRef(new Set());
  const missingCountRef = useRef(0);
  const missingToastRef = useRef(null);
  const draggedItemRef = useRef(null);
  const collapsedGroupsRef = useRef(new WeakSet());
  const itemKeysRef = useRef(new WeakMap());
  const itemKeyCountRef = useRef(0);

  const fxRef = useRef(null);
  const shapeMenuRef = useRef(null);
  const canvasBgRef = useRef(null);
  const textColorMenuRef = useRef(null);
  const linkMenuRef = useRef(null);

  const [bgColor, setBgColor] = useState(initialData.bgColor);
  const [bgImage, setBgImage] = useState(initialData.bgImage);
  const cardStyleRef = useRef({
    bgColor: initialData.bgColor,
    bgImage: initialData.bgImage,
  });

  const [rawHtmlMode, setRawHtmlMode] = useState(false);
  const [rawHtmlCode, setRawHtmlCode] = useState(initialData.pageHtml);
  const [isExpanded, setIsExpanded] = useState(false);
  const [canvasFit, setCanvasFit] = useState(1);
  const [toast, setToast] = useState(null);

  const [showFxMenu, setShowFxMenu] = useState(false);
  const [showShapeMenu, setShowShapeMenu] = useState(false);
  const [showCanvasBgMenu, setShowCanvasBgMenu] = useState(false);
  const [showTextColorMenu, setShowTextColorMenu] = useState(false);
  const [showLinkMenu, setShowLinkMenu] = useState(false);
  const [showGridlines, setShowGridlines] = useState(false);
  const [showItemsPane, setShowItemsPane] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);

  const [showShadowMenu, setShowShadowMenu] = useState(false);
  const [showRoundedMenu, setShowRoundedMenu] = useState(false);
  const [cornerAmount, setCornerAmount] = useState(12);
  const [showBorderMenu, setShowBorderMenu] = useState(false);
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);

  const [activeElement, setActiveElement] = useState(null);
  const [aspectRatioText, setAspectRatioText] = useState("");
  const [pickedBlocks, setPickedBlocks] = useState([]);
  const [selectBox, setSelectBox] = useState(null);
  const [snapGuide, setSnapGuide] = useState(null);
  const [, setDragFrame] = useState(0);
  const [editingItem, setEditingItem] = useState(null);
  const [renamingItem, setRenamingItem] = useState(null);
  const [dropTargetEl, setDropTargetEl] = useState(null);

  const [pictureIssues, setPictureIssues] = useState({ missing: [], marks: [] });
  const [failedPictures, setFailedPictures] = useState(() => new Set());
  const [pictureBusy, setPictureBusy] = useState(null);

  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
  const [textFormat, setTextFormat] = useState({ block: "p", font: "", size: null });
  const [lengthUnit, setLengthUnit] = useState(() => {
    try {
      return localStorage.getItem("vshield_canvas_unit") === "cm" ? "cm" : "px";
    } catch {
      return "px";
    }
  });

  const [selectionColorMenu, setSelectionColorMenu] = useState({
    visible: false,
    top: 0,
    left: 0,
  });

  const [linkUrl, setLinkUrl] = useState("https://");
  const [linkText, setLinkText] = useState("");
  const [linkNewTab, setLinkNewTab] = useState(true);
  const [linkNeedsText, setLinkNeedsText] = useState(false);

  const showToast = useCallback((message, type = "info", title) => {
    setToast({ message, type, title });
  }, [setToast]);

  const changeLengthUnit = (unit) => {
    setLengthUnit(unit);
    try {
      localStorage.setItem("vshield_canvas_unit", unit);
    } catch {
      /* ignore */
    }
  };

  const emitFullCertificate = useCallback(
    (pageHtml, styleOverrides = {}) => {
      const nextStyle = { ...cardStyleRef.current, ...styleOverrides };
      cardStyleRef.current = nextStyle;
      onChange?.(
        buildCertificateHtml({
          bodyHtml: pageHtml,
          bgColor: nextStyle.bgColor,
          bgImage: nextStyle.bgImage,
        }),
      );
    },
    [onChange],
  );

  // Emit initial laid-out document once so parent always holds the exact current state.
  useEffect(() => {
    emitFullCertificate(internalHtmlRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const publishHistory = useCallback(() => {
    const h = historyRef.current;
    setHistoryState({ canUndo: canUndo(h), canRedo: canRedo(h) });
  }, []);

  const emitChange = useCallback(
    (html, styleOverrides = {}) => {
      const updated = html || "";
      internalHtmlRef.current = updated;
      emitFullCertificate(updated, styleOverrides);
      const typing = typingRef.current;
      typingRef.current = false;
      historyRef.current = recordStep(historyRef.current, updated, { typing });
      publishHistory();
    },
    [emitFullCertificate, publishHistory],
  );

  const restoreHistoryStep = useCallback(
    (step) => {
      const moved = moveTo(historyRef.current, step);
      if (!moved) return false;
      historyRef.current = moved;
      const restored = moved.stack[step];
      internalHtmlRef.current = restored;
      if (editorRef.current) editorRef.current.innerHTML = restored;
      editingRef.current = null;
      setEditingItem(null);
      setPickedBlocks([]);
      setRawHtmlCode(restored);
      setActiveElement(null);
      emitFullCertificate(restored);
      publishHistory();
      return true;
    },
    [emitFullCertificate, publishHistory],
  );

  const handleUndo = useCallback(() => {
    const h = historyRef.current;
    if (h && restoreHistoryStep(h.index - 1)) {
      showToast("Undo", "info");
    }
  }, [restoreHistoryStep, showToast]);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    if (h && restoreHistoryStep(h.index + 1)) {
      showToast("Redo", "info");
    }
  }, [restoreHistoryStep, showToast]);

  // Scale the 840x504 certificate frame cleanly inside inline or fullscreen containers without scrolling.
  useEffect(() => {
    const sc = scrollerRef.current;
    if (!sc) return undefined;
    const measure = () => {
      const gutter = isExpanded ? 48 : CANVAS_GUTTER_PX * 2;
      const inlineCap =
        typeof window !== "undefined"
          ? Math.max(260, Math.round(window.innerHeight * 0.48))
          : CERT_OUTER_HEIGHT;
      const availH = isExpanded ? sc.clientHeight - gutter : inlineCap;
      const next = fitCertificateScale(sc.clientWidth - gutter, availH, {
        fullScreen: true,
      });
      setCanvasFit((prev) => (Math.abs(prev - next) < 0.001 ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(() => window.requestAnimationFrame(measure));
    observer.observe(sc);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [rawHtmlMode, isExpanded, showItemsPane]);

  // Lock body scroll in fullscreen.
  useEffect(() => {
    if (!isExpanded) return undefined;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [isExpanded]);

  // ---------------------------------------------------------------
  // Pictures: scan missing/broken/embedded images & upload via S3
  // ---------------------------------------------------------------
  const isMissingPicture = useCallback(
    (src) => classifyPicture(src) === "missing" || failedPictures.has(src),
    [failedPictures],
  );

  const scanPictures = useCallback(() => {
    const html = rawHtmlMode ? rawHtmlCode : editorRef.current?.innerHTML ?? "";
    const missing = [
      ...new Set([
        ...missingPictures(html),
        ...findPictures(html).map((p) => p.src).filter((src) => failedPictures.has(src)),
        ...(bgImage && classifyPicture(bgImage) === "missing" ? [bgImage] : []),
      ]),
    ];

    const marks = [];
    const editor = editorRef.current;
    if (!rawHtmlMode && editor && scrollerRef.current) {
      const mark = (el, src, kind) => {
        const at = toOverlayRef.current?.(el.getBoundingClientRect());
        if (!at) return;
        marks.push({
          key: `${marks.length}-${src}`,
          src,
          kind,
          left: at.left,
          top: at.top,
          width: Math.max(at.width, 140),
          height: Math.max(at.height, 64),
        });
      };
      editor.querySelectorAll("img").forEach((img) => {
        const src = img.getAttribute("src") || "";
        if (src && isMissingPicture(src)) mark(img, src, "img");
      });
      editor.querySelectorAll('[style*="url("]').forEach((el) => {
        findPictures(`<i style="${el.getAttribute("style") || ""}">`)
          .filter((p) => p.kind === "background" && isMissingPicture(p.src))
          .slice(0, 1)
          .forEach((p) => mark(el, p.src, "background"));
      });
    }

    setPictureIssues((prev) =>
      JSON.stringify(prev) === JSON.stringify({ missing, marks }) ? prev : { missing, marks },
    );

    if (missing.length !== missingCountRef.current) clearTimeout(missingToastRef.current);
    if (missing.length > missingCountRef.current) {
      const count = missing.length;
      missingToastRef.current = setTimeout(() => {
        showToast(
          `${picturesLabel(count)} cannot be shown in the certificate. Upload ${count === 1 ? "it" : "each one"} where marked.`,
          "warning",
        );
      }, 900);
    }
    missingCountRef.current = missing.length;
    return html;
  }, [rawHtmlMode, rawHtmlCode, failedPictures, isMissingPicture, bgImage, showToast]);

  useEffect(() => {
    const onError = (event) => {
      const img = event.target;
      if (img?.tagName !== "IMG" || !editorRef.current?.contains(img)) return;
      const src = img.getAttribute("src") || "";
      if (classifyPicture(src) !== "external") return;
      setFailedPictures((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));
    };
    document.addEventListener("error", onError, true);
    return () => document.removeEventListener("error", onError, true);
  }, []);

  const uploadPicture = useCallback(async (file, name) => {
    const problem = pictureFileProblem(file);
    if (problem) throw new Error(problem);
    return api.media.uploadImage(file, name);
  }, []);

  const replacePictureOnPage = useCallback(
    (from, to) => {
      if (bgImage === from) {
        setBgImage(to);
        emitFullCertificate(rawHtmlMode ? rawHtmlCode : editorRef.current?.innerHTML ?? internalHtmlRef.current, {
          bgImage: to,
        });
      }
      if (rawHtmlMode) {
        const next = replacePicture(rawHtmlCode, from, to);
        if (next === rawHtmlCode) return bgImage === from;
        setRawHtmlCode(next);
        emitChange(next);
        return true;
      }
      const editor = editorRef.current;
      if (!editor) return bgImage === from;
      const next = replacePicture(editor.innerHTML, from, to);
      if (next === editor.innerHTML) return bgImage === from;
      editor.innerHTML = next;
      internalHtmlRef.current = next;
      setActiveElement(null);
      emitChange(next);
      return true;
    },
    [bgImage, rawHtmlMode, rawHtmlCode, emitChange, emitFullCertificate],
  );

  const moveEmbeddedPictures = useCallback(
    async (html) => {
      const embedded = [...embeddedPictures(html)];
      if (bgImage && classifyPicture(bgImage) === "embedded") embedded.push(bgImage);
      const pending = [...new Set(embedded)].filter((src) => !movedPicturesRef.current.has(src));
      if (!pending.length) return;
      pending.forEach((src) => movedPicturesRef.current.add(src));
      let moved = 0;
      let failure = "";
      for (const src of pending) {
        try {
          const blob = dataUrlToBlob(src);
          const ext = (blob?.type || "").split("/")[1] || "png";
          const url = await uploadPicture(blob, `certificate-picture.${ext}`);
          if (replacePictureOnPage(src, url)) moved += 1;
        } catch (error) {
          failure = error?.message || "Upload failed";
        }
      }
      if (moved) showToast(`${picturesLabel(moved)} moved to picture storage.`, "success");
      if (failure) {
        showToast(`A pasted picture couldn't be moved to picture storage: ${failure}`, "warning");
      }
    },
    [bgImage, uploadPicture, replacePictureOnPage, showToast],
  );

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const html = scanPictures();
      moveEmbeddedPictures(html);
    });
    return () => cancelAnimationFrame(frame);
  }, [rawHtmlMode, isExpanded, rawHtmlCode, bgImage, scanPictures, moveEmbeddedPictures]);

  useEffect(() => {
    window.addEventListener("resize", scanPictures);
    return () => window.removeEventListener("resize", scanPictures);
  }, [scanPictures]);

  const startPictureReplace = (src) => {
    replaceTargetRef.current = src;
    replaceInputRef.current?.click();
  };

  const handlePictureReplaceFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const from = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!file || from == null) return;
    setPictureBusy(from);
    try {
      const url = await uploadPicture(file);
      replacePictureOnPage(from, url);
      setFailedPictures((prev) => {
        if (!prev.has(from)) return prev;
        const next = new Set(prev);
        next.delete(from);
        return next;
      });
      const left = pictureIssues.missing.filter((src) => src !== from).length;
      showToast(
        left ? `Picture uploaded. ${picturesLabel(left)} still to go.` : "All pictures are ready.",
        "success",
      );
    } catch (error) {
      showToast(error?.message || "The picture couldn't be uploaded.", "error");
    } finally {
      setPictureBusy(null);
    }
  };

  // ---------------------------------------------------------------
  // Canvas DOM helpers & Geometry (fixed 780x480 inside 800x500 card)
  // ---------------------------------------------------------------
  const pageEl = () => pageOf(editorRef.current);
  const isGroupEl = (el) => Boolean(el?.classList?.contains(GROUP_CLASS));
  const isItemEl = (el) => Boolean(el?.classList?.contains(ITEM_CLASS));

  const pageScale = () => {
    const page = pageEl();
    if (!page || !page.offsetWidth) return 1;
    const k = page.getBoundingClientRect().width / page.offsetWidth;
    return k > 0.05 && Number.isFinite(k) ? k : 1;
  };

  const overlayScale = () => {
    const sc = scrollerRef.current;
    if (!sc || !sc.offsetWidth) return 1;
    const k = sc.getBoundingClientRect().width / sc.offsetWidth;
    return k > 0.05 && Number.isFinite(k) ? k : 1;
  };

  const toOverlay = (rect) => {
    const sc = scrollerRef.current;
    if (!sc || !rect) return null;
    const k = overlayScale();
    const area = sc.getBoundingClientRect();
    return {
      left: (rect.left - area.left) / k + sc.scrollLeft,
      top: (rect.top - area.top) / k + sc.scrollTop,
      width: rect.width / k,
      height: rect.height / k,
    };
  };

  const pageRectOf = (el) => {
    const own = readRect(el);
    const parent = el.parentElement;
    if (isGroupEl(parent)) {
      const g = readRect(parent);
      return { ...own, left: own.left + g.left, top: own.top + g.top };
    }
    return own;
  };

  const containerBoxOf = (el) => {
    const parent = el.parentElement;
    if (isGroupEl(parent)) {
      const g = readRect(parent);
      return { left: 0, top: 0, width: g.width, height: g.height };
    }
    return { left: 0, top: 0, width: CERT_INNER_WIDTH, height: CERT_INNER_HEIGHT };
  };

  const topItemOf = (node) => {
    const page = pageEl();
    let at = node?.nodeType === 1 ? node : node?.parentElement;
    while (at && at !== page && editorRef.current?.contains(at)) {
      if (at.parentElement === page && isItemEl(at)) return at;
      at = at.parentElement;
    }
    return null;
  };

  const partOf = (group, node) => {
    let at = node?.nodeType === 1 ? node : node?.parentElement;
    while (at && at !== group) {
      if (at.parentElement === group && isItemEl(at)) return at;
      at = at.parentElement;
    }
    return null;
  };

  const px0 = (v) => parseFloat(v) || 0;

  const fitGroup = (group) => {
    if (!layerItems(group).length) {
      group.remove();
      return;
    }
    const parts = layerItems(group).filter((p) => p.style.display !== "none");
    if (!parts.length) return;
    const box = unionRects(parts.map(readRect));
    const g = readRect(group);
    if (Math.abs(box.left) >= 0.5 || Math.abs(box.top) >= 0.5) {
      parts.forEach((p) => {
        const r = readRect(p);
        writeRect(p, { left: r.left - box.left, top: r.top - box.top }, { height: false });
      });
      layerItems(group)
        .filter((p) => p.style.display === "none")
        .forEach((p) => writeRect(p, { left: px0(p.style.left) - box.left, top: px0(p.style.top) - box.top }, { height: false }));
    }
    const placed = clampToCertificate(
      { left: g.left + box.left, top: g.top + box.top, width: box.width, height: box.height },
      CERT_INNER_WIDTH,
      CERT_INNER_HEIGHT,
    );
    writeRect(group, placed);
  };

  const tidyPage = () => {
    const page = pageEl();
    if (!page) return;
    for (const node of Array.from(page.childNodes)) {
      if (node.nodeType !== 1 || !isItemEl(node)) {
        if (node.nodeType === 1 && node.textContent.trim()) {
          node.classList.add(ITEM_CLASS);
          node.setAttribute("data-type", "text");
          writeRect(node, { left: 40, top: 40, width: Math.min(400, CERT_INNER_WIDTH - 80) }, { height: false });
        } else {
          node.remove();
        }
      }
    }
    layerItems(page).forEach((el) => {
      if (isGroupEl(el)) {
        renumberLayers(el);
        fitGroup(el);
      }
    });
    renumberLayers(page);
    page.setAttribute("data-page-width", String(CERT_INNER_WIDTH));
    page.setAttribute("data-min-height", String(CERT_INNER_HEIGHT));
    page.style.width = `${CERT_INNER_WIDTH}px`;
    page.style.height = `${CERT_INNER_HEIGHT}px`;
    page.style.overflow = "hidden";
  };

  useLayoutEffect(() => {
    toOverlayRef.current = toOverlay;
    tidyPageRef.current = tidyPage;
  });

  // ---------------------------------------------------------------
  // Selection & Text Editing
  // ---------------------------------------------------------------
  const isEditorSelection = useCallback((range) => {
    if (!range || !editorRef.current) return false;
    const common = range.commonAncestorContainer;
    const node = common.nodeType === Node.TEXT_NODE ? common.parentNode : common;
    return editorRef.current.contains(node);
  }, []);

  const saveSelection = useCallback(() => {
    if (rawHtmlMode || !editorRef.current) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (isEditorSelection(range)) {
      savedSelectionRef.current = range.cloneRange();
    }
  }, [isEditorSelection, rawHtmlMode]);

  const restoreSelection = useCallback(() => {
    const host = editingRef.current;
    if (!host || !host.isConnected) return false;
    host.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return false;
    const saved = savedSelectionRef.current;
    if (saved && host.contains(saved.startContainer)) {
      try {
        selection.removeAllRanges();
        selection.addRange(saved);
        return true;
      } catch {
        /* ignore */
      }
    }
    const range = document.createRange();
    range.selectNodeContents(host);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }, []);

  const synchroniseEditorValue = useCallback(() => {
    if (!editorRef.current) return;
    tidyPageRef.current?.();
    const updatedHtml = stripEditorAttributes(editorRef.current.innerHTML);
    emitChange(updatedHtml);
    saveSelection();
    setDragFrame((n) => n + 1);
  }, [emitChange, saveSelection]);

  const selectedItems = useCallback(() => {
    const live = (el) => el?.isConnected && editorRef.current?.contains(el);
    if (pickedBlocks.length) return pickedBlocks.filter(live);
    return live(activeElement?.element) ? [activeElement.element] : [];
  }, [activeElement, pickedBlocks]);

  const selectCanvasItem = useCallback((canvasItem) => {
    if (!canvasItem) return;
    const isGroup = isGroupEl(canvasItem);
    const innerA = isGroup ? null : canvasItem.querySelector("a");
    const innerImg = isGroup ? null : canvasItem.querySelector("img");
    const currentBg = innerA
      ? innerA.style.backgroundColor
      : canvasItem.style.backgroundColor || window.getComputedStyle(canvasItem).backgroundColor;
    const elForRadius = innerA || innerImg || canvasItem;
    const currentRadius =
      elForRadius.style.borderRadius || window.getComputedStyle(elForRadius).borderRadius || "0px";
    const rect = readRect(canvasItem);
    setPickedBlocks([]);
    setActiveElement({
      element: canvasItem,
      type: canvasItem.getAttribute("data-type") || "shape",
      width: rect.width,
      height: rect.height,
      color: currentBg,
      borderRadius: currentRadius,
    });
    setAspectRatioText(calculateAspectRatio(rect.width, rect.height));
    setShowShadowMenu(false);
    setShowRoundedMenu(false);
    setShowBorderMenu(false);
    setShowLayoutMenu(false);
  }, []);

  const selectItems = useCallback(
    (items) => {
      const unique = [...new Set(items.filter(Boolean))];
      if (unique.length === 1) selectCanvasItem(unique[0]);
      else {
        setActiveElement(null);
        setPickedBlocks(unique);
      }
    },
    [selectCanvasItem],
  );

  const hasText = (el) =>
    Boolean(el) && !isGroupEl(el) && el.getAttribute("data-type") !== "image" && !el.matches("img, hr");

  const stopEditing = useCallback(() => {
    const el = editingRef.current;
    if (!el) return;
    editingRef.current = null;
    setEditingItem(null);
    if (el.isConnected) {
      el.removeAttribute("contenteditable");
      el.removeAttribute("spellcheck");
      window.getSelection()?.removeAllRanges();
      synchroniseEditorValue();
    }
  }, [synchroniseEditorValue]);

  const clearSelection = useCallback(() => {
    stopEditing();
    setActiveElement(null);
    setPickedBlocks([]);
    setShowShadowMenu(false);
    setShowRoundedMenu(false);
    setShowBorderMenu(false);
    setShowLayoutMenu(false);
  }, [stopEditing]);

  const caretRangeAt = (x, y) => {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (!pos) return null;
      const range = document.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
      return range;
    }
    return null;
  };

  const startEditing = (el, { x, y, selectAll = false } = {}) => {
    if (!hasText(el) || disabled || rawHtmlMode) return;
    if (editingRef.current && editingRef.current !== el) stopEditing();
    editingRef.current = el;
    setEditingItem(el);
    el.setAttribute("contenteditable", "true");
    el.setAttribute("spellcheck", "true");
    el.focus({ preventScroll: true });
    const selection = window.getSelection();
    let range = x != null ? caretRangeAt(x, y) : null;
    if (!range || !el.contains(range.startContainer) || selectAll) {
      range = document.createRange();
      range.selectNodeContents(el);
      if (!selectAll) range.collapse(false);
    }
    selection.removeAllRanges();
    selection.addRange(range);
    saveSelection();
  };

  // Populate editor DOM whenever switching back from HTML mode or toggling fullscreen.
  useLayoutEffect(() => {
    if (rawHtmlMode || !editorRef.current) return;
    const html = ensureCertificatePageHtml(internalHtmlRef.current);
    if (editorRef.current.innerHTML !== html) {
      editorRef.current.innerHTML = html;
    }
    editingRef.current = null;
    setEditingItem(null);
    internalHtmlRef.current = html;
    setRawHtmlCode(html);
  }, [rawHtmlMode, isExpanded]);

  // Outside clicks close toolbar popovers.
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (fxRef.current && !fxRef.current.contains(event.target)) setShowFxMenu(false);
      if (shapeMenuRef.current && !shapeMenuRef.current.contains(event.target)) setShowShapeMenu(false);
      if (canvasBgRef.current && !canvasBgRef.current.contains(event.target)) setShowCanvasBgMenu(false);
      if (textColorMenuRef.current && !textColorMenuRef.current.contains(event.target)) setShowTextColorMenu(false);
      if (linkMenuRef.current && !linkMenuRef.current.contains(event.target)) setShowLinkMenu(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Read current block/font/size at caret & manage floating selection color bar.
  const readTextFormat = useCallback((range) => {
    const editor = editorRef.current;
    if (!editor || !range) return;
    let node = range.startContainer;
    if (node.nodeType !== 1) node = node.parentElement;
    if (!node || !editor.contains(node)) return;
    let block = "p";
    for (let at = node; at && at !== editor; at = at.parentElement) {
      if (/^(P|H[1-6]|BLOCKQUOTE|PRE)$/.test(at.tagName)) {
        block = at.tagName.toLowerCase();
        break;
      }
    }
    const cs = window.getComputedStyle(node);
    const next = { block, font: firstFontFamily(cs.fontFamily), size: fontSizePx(cs.fontSize) };
    setTextFormat((prev) =>
      prev.block === next.block && prev.font === next.font && prev.size === next.size ? prev : next,
    );
  }, []);

  const handleTextSelectionChange = useCallback(() => {
    const current = window.getSelection();
    if (!rawHtmlMode && current?.rangeCount && isEditorSelection(current.getRangeAt(0))) {
      readTextFormat(current.getRangeAt(0));
    }
    if (rawHtmlMode || disabled) {
      setSelectionColorMenu((prev) => ({ ...prev, visible: false }));
      return;
    }
    if (!current || current.isCollapsed || current.rangeCount === 0) {
      setSelectionColorMenu((prev) => ({ ...prev, visible: false }));
      return;
    }
    const range = current.getRangeAt(0);
    if (!isEditorSelection(range) || !current.toString().trim()) {
      setSelectionColorMenu((prev) => ({ ...prev, visible: false }));
      return;
    }
    const rect = range.getBoundingClientRect();
    const workspaceRect = workspaceRef.current?.getBoundingClientRect();
    if (workspaceRect) {
      setSelectionColorMenu({
        visible: true,
        top: Math.max(10, rect.top - workspaceRect.top - 46),
        left: Math.max(10, rect.left - workspaceRect.left),
      });
      savedSelectionRef.current = range.cloneRange();
    }
  }, [disabled, isEditorSelection, rawHtmlMode, readTextFormat]);

  useEffect(() => {
    document.addEventListener("selectionchange", handleTextSelectionChange);
    return () => document.removeEventListener("selectionchange", handleTextSelectionChange);
  }, [handleTextSelectionChange]);

  // ---------------------------------------------------------------
  // Text formatting commands
  // ---------------------------------------------------------------
  const selectLineAtCaret = () => {
    const editor = editingRef.current;
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount) return false;
    if (!selection.isCollapsed) return true;
    let node = selection.getRangeAt(0).startContainer;
    if (node.nodeType !== 1) node = node.parentElement;
    let line = null;
    for (let at = node; at && at !== editor; at = at.parentElement) {
      if (/^(P|H[1-6]|LI|BLOCKQUOTE|A|SPAN|DIV|TD)$/.test(at.tagName) && at.textContent.trim()) {
        line = at;
        if (/^(P|H[1-6]|LI|BLOCKQUOTE)$/.test(at.tagName) || at.getAttribute("contenteditable") === "true") break;
      }
    }
    const range = document.createRange();
    range.selectNodeContents(line || editor);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  };

  const withTextTarget = (run, { wholeLine = false } = {}) => {
    if (disabled || rawHtmlMode) return false;
    if (restoreSelection()) {
      if (wholeLine) selectLineAtCaret();
      run();
      saveSelection();
      synchroniseEditorValue();
      return true;
    }
    const items = selectedItems()
      .flatMap((el) => (isGroupEl(el) ? layerItems(el) : [el]))
      .filter(hasText);
    if (!items.length) return false;
    const selection = window.getSelection();
    items.forEach((el) => {
      el.setAttribute("contenteditable", "true");
      el.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
      run();
      el.removeAttribute("contenteditable");
    });
    selection.removeAllRanges();
    synchroniseEditorValue();
    return true;
  };

  const runCommand = (command, commandValue = null) => {
    const done = withTextTarget(() => {
      try {
        document.execCommand(command, false, commandValue);
      } catch (error) {
        console.error(`Editor command failed: ${command}`, error);
      }
    });
    if (!done) showToast("Select a text item, or double-click one to edit it, first.", "info");
  };

  const applyFontSizePx = (px) => {
    const editor = editorRef.current;
    if (!editor || !px) return;
    const done = withTextTarget(
      () => {
        const before = new Set(editor.querySelectorAll('font[size="7"]'));
        document.execCommand("styleWithCSS", false, false);
        document.execCommand("fontSize", false, "7");
        editor.querySelectorAll('font[size="7"]').forEach((font) => {
          if (before.has(font)) return;
          const span = document.createElement("span");
          span.style.fontSize = `${px}px`;
          if (font.getAttribute("color")) span.style.color = font.getAttribute("color");
          if (font.getAttribute("face")) span.style.fontFamily = font.getAttribute("face");
          while (font.firstChild) span.appendChild(font.firstChild);
          span.querySelectorAll('[style*="font-size"]').forEach((n) => {
            n.style.fontSize = "";
            if (!n.getAttribute("style")) n.removeAttribute("style");
          });
          font.replaceWith(span);
        });
      },
      { wholeLine: true },
    );
    if (done) setTextFormat((prev) => ({ ...prev, size: px }));
    else showToast("Select a text item, or double-click one, to change its font size.", "info");
  };

  const applyFontFamily = (family) => {
    const done = withTextTarget(
      () => {
        document.execCommand("styleWithCSS", false, false);
        document.execCommand("fontName", false, family);
      },
      { wholeLine: true },
    );
    if (done) setTextFormat((prev) => ({ ...prev, font: firstFontFamily(family) }));
    else showToast("Select a text item, or double-click one, to change its font.", "info");
  };

  const applyTextColour = (colour, { highlight = false } = {}) => {
    const done = withTextTarget(
      () => {
        document.execCommand("styleWithCSS", false, true);
        document.execCommand(highlight ? "hiliteColor" : "foreColor", false, colour);
        document.execCommand("styleWithCSS", false, false);
      },
      { wholeLine: true },
    );
    if (!done) showToast("Select a text item, or highlight text, to colour it.", "info");
  };

  const handleEyedropperForText = async () => {
    if (!window.EyeDropper) {
      showToast("EyeDropper is not supported in this browser.", "warning");
      return;
    }
    try {
      const eyeDropper = new window.EyeDropper();
      const result = await eyeDropper.open();
      if (result?.sRGBHex) applyTextColour(result.sRGBHex);
    } catch {
      /* canceled */
    }
  };

  const JUSTIFY = { left: "flex-start", center: "center", right: "flex-end" };
  const alignText = (side) => {
    if (disabled || rawHtmlMode) return;
    const host = editingRef.current;
    if (host && restoreSelection()) {
      const selection = window.getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
      const blockOf = (node) => {
        let at = node?.nodeType === 1 ? node : node?.parentElement;
        while (at && at !== host) {
          if (/^(P|H[1-6]|LI|BLOCKQUOTE|PRE|DIV|TD)$/.test(at.tagName)) return at;
          at = at.parentElement;
        }
        return host;
      };
      const blocks = new Set([blockOf(range?.startContainer), blockOf(range?.endContainer)]);
      blocks.forEach((b) => {
        b.style.textAlign = side;
      });
      synchroniseEditorValue();
      return;
    }
    const items = selectedItems().flatMap((el) => (isGroupEl(el) ? layerItems(el) : [el])).filter(hasText);
    if (!items.length) {
      showToast("Select a text item, shape or button first, or double-click into its text.", "info");
      return;
    }
    items.forEach((el) => {
      el.style.textAlign = side;
      el.querySelectorAll("[style*='text-align']").forEach((n) => {
        n.style.textAlign = "";
      });
      el.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, div, a").forEach((n) => {
        if (n.style.textAlign) n.style.textAlign = side;
      });
      const flexParts = [el, ...el.querySelectorAll("*")].filter(
        (n) => /flex/.test(window.getComputedStyle(n).display) && window.getComputedStyle(n).flexDirection.startsWith("row"),
      );
      flexParts.forEach((n) => {
        n.style.justifyContent = JUSTIFY[side];
      });
    });
    synchroniseEditorValue();
    setDragFrame((n) => n + 1);
  };

  const VALIGN = { top: "flex-start", middle: "center", bottom: "flex-end" };
  const VALIGN_WRAP = "vshield-valign";
  const valignText = (where) => {
    if (disabled || rawHtmlMode) return;
    const items = (editingRef.current ? [editingRef.current] : selectedItems())
      .flatMap((el) => (isGroupEl(el) ? layerItems(el) : [el]))
      .filter((el) => !isGroupEl(el));
    if (!items.length) {
      showToast("Select an item first.", "info");
      return;
    }
    items.forEach((el) => {
      const cs = window.getComputedStyle(el);
      if (/flex/.test(cs.display) && cs.flexDirection.startsWith("row")) {
        el.style.alignItems = VALIGN[where];
      } else {
        let wrap = el.children.length === 1 && el.firstElementChild.classList.contains(VALIGN_WRAP) ? el.firstElementChild : null;
        if (!wrap) {
          wrap = document.createElement("div");
          wrap.className = VALIGN_WRAP;
          wrap.style.width = "100%";
          while (el.firstChild) wrap.appendChild(el.firstChild);
          el.appendChild(wrap);
        }
        el.style.display = "flex";
        el.style.flexDirection = "column";
        el.style.justifyContent = VALIGN[where];
      }
      if (!el.style.height || el.style.height === "auto") el.style.height = `${el.offsetHeight}px`;
    });
    synchroniseEditorValue();
    setDragFrame((n) => n + 1);
  };

  // ---------------------------------------------------------------
  // Inserting items (text, shapes, buttons, images, links, fx)
  // ---------------------------------------------------------------
  const insertCanvasItem = (itemHtml, { select = true } = {}) => {
    const page = pageEl();
    if (!page) return [];
    stopEditing();
    const temp = document.createElement("div");
    temp.innerHTML = stripEditorAttributes(itemHtml);
    const blocks = Array.from(temp.children).filter(
      (n) => !(n.tagName === "P" && !n.textContent.trim() && !n.querySelector("img, input")),
    );
    if (!blocks.length) return [];

    let nextTop = null;
    const placed = blocks.map((el) => {
      if (!el.classList.contains(ITEM_CLASS)) {
        el.classList.add(ITEM_CLASS);
        el.setAttribute("data-type", el.querySelector("img") ? "image" : "text");
      }
      el.style.position = "absolute";
      el.style.left = "0px";
      el.style.top = "0px";
      el.style.margin = "0px";
      el.style.visibility = "hidden";
      page.appendChild(el);
      const w = Math.min(CERT_INNER_WIDTH, el.offsetWidth || 200);
      const h = el.offsetHeight || 40;
      const top = nextTop ?? Math.max(24, Math.round((CERT_INNER_HEIGHT - h) / 2));
      const rect = clampToCertificate(
        { left: (CERT_INNER_WIDTH - w) / 2, top, width: w, height: h },
        CERT_INNER_WIDTH,
        CERT_INNER_HEIGHT,
      );
      el.style.maxWidth = "none";
      writeRect(el, rect, { height: Boolean(el.style.height && el.style.height !== "auto") });
      el.style.visibility = "";
      nextTop = rect.top + h + 12;
      return el;
    });
    renumberLayers(page);
    synchroniseEditorValue();
    if (select) selectItems(placed);
    return placed;
  };

  const insertTextBox = () => {
    if (disabled || rawHtmlMode) return;
    const textHtml = `
      <div id="${nextUid("txt")}" class="${ITEM_CLASS} vshield-textbox" data-type="text" style="display: block; width: 260px; padding: 6px 8px; background-color: transparent; box-shadow: none; font-size: 14px; line-height: 1.5; color: #1E293B;">Type your text here</div>
    `;
    const [item] = insertCanvasItem(textHtml);
    if (item) startEditing(item, { selectAll: true });
  };

  const insertShape = (shapeType) => {
    setShowShapeMenu(false);
    if (disabled || rawHtmlMode) return;
    const shapeId = nextUid("shape");
    let shapeHtml;
    switch (shapeType) {
      case "circle":
        shapeHtml = `
          <div id="${shapeId}" class="${ITEM_CLASS}" data-type="shape" style="position: relative; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 110px; height: 110px; background-color: #E60000; border-radius: 50%; cursor: move; text-align: center; box-shadow: none;">
            <div style="outline: none; max-width: 85%; word-break: break-word; color: #FFFFFF; font-weight: bold; font-size: 12px;">CERTIFIED</div>
          </div>
        `;
        break;
      case "rounded":
        shapeHtml = `
          <div id="${shapeId}" class="${ITEM_CLASS}" data-type="shape" style="position: relative; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 160px; height: 70px; background-color: #2563EB; border-radius: 12px; cursor: move; text-align: center; box-shadow: none;">
            <div style="outline: none; max-width: 90%; word-break: break-word; color: #FFFFFF; font-weight: bold; font-size: 13px;">Badge Text</div>
          </div>
        `;
        break;
      case "ellipse":
        shapeHtml = `
          <div id="${shapeId}" class="${ITEM_CLASS}" data-type="shape" style="position: relative; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 180px; height: 44px; background-color: #16A34A; border-radius: 9999px; cursor: move; text-align: center; box-shadow: none;">
            <div style="outline: none; max-width: 90%; word-break: break-word; color: #FFFFFF; font-weight: bold; font-size: 12px;">Security Verified</div>
          </div>
        `;
        break;
      case "divider":
        shapeHtml = `
          <div id="${shapeId}" class="${ITEM_CLASS}" data-type="shape" style="position: relative; box-sizing: border-box; display: block; width: 520px; height: 3px; background-color: #CBD5E1; cursor: move; box-shadow: none;"></div>
        `;
        break;
      case "card":
        shapeHtml = `
          <div id="${shapeId}" class="${ITEM_CLASS}" data-type="shape" style="position: relative; box-sizing: border-box; display: flex; align-items: center; justify-content: center; width: 500px; min-height: 58px; padding: 12px 18px; background-color: #FEF2F2; border-left: 5px solid #E60000; border-radius: 8px; cursor: move; box-shadow: none; text-align: center;">
            <div style="outline: none; width: 100%; color: #991B1B; font-size: 12px; font-weight: 700;">Official Cyber Security Compliance Accreditation</div>
          </div>
        `;
        break;
      case "rect":
      default:
        shapeHtml = `
          <div id="${shapeId}" class="${ITEM_CLASS}" data-type="shape" style="position: relative; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 160px; height: 80px; background-color: #0F172A; border-radius: 4px; cursor: move; text-align: center; box-shadow: none;">
            <div style="outline: none; max-width: 90%; word-break: break-word; color: #FFFFFF; font-weight: bold; font-size: 13px;">Shape Text</div>
          </div>
        `;
        break;
    }
    insertCanvasItem(shapeHtml);
    showToast("Shape added. Double-click to edit its text.", "success");
  };

  const insertPictureFile = async (file) => {
    if (!file || !editorRef.current) return;
    const problem = pictureFileProblem(file);
    if (problem) {
      showToast(problem, "warning", "Input Required");
      return;
    }
    setPictureBusy("toolbar");
    showToast("Uploading picture...", "info");
    try {
      const url = await uploadPicture(file);
      const alt = String(file.name || "Certificate picture").replace(/[&<>"]/g, "");
      insertCanvasItem(`
        <div id="${nextUid("img")}" class="${ITEM_CLASS}" data-type="image" style="display: block; width: 200px; box-shadow: none;">
          <img src="${url}" alt="${alt}" style="display: block; width: 100%; height: auto; border-radius: 8px; pointer-events: none; box-shadow: none;" />
        </div>
      `);
      showToast("Picture added. Drag to move or use handles to resize.", "success");
    } catch (error) {
      showToast(error?.message || "The picture couldn't be uploaded.", "error");
    } finally {
      setPictureBusy(null);
    }
  };

  const handleImageUpload = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) insertPictureFile(file);
  };

  const handleBgImageUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const problem = pictureFileProblem(file);
    if (problem) {
      showToast(problem, "warning", "Input Required");
      return;
    }
    setPictureBusy("bg");
    showToast("Uploading background image...", "info");
    try {
      const url = await uploadPicture(file);
      setBgImage(url);
      emitFullCertificate(rawHtmlMode ? rawHtmlCode : editorRef.current?.innerHTML ?? internalHtmlRef.current, {
        bgImage: url,
      });
      showToast("Canvas background image updated.", "success");
    } catch (error) {
      showToast(error?.message || "Background image couldn't be uploaded.", "error");
    } finally {
      setPictureBusy(null);
    }
  };

  const clearBgImage = () => {
    setBgImage("");
    emitFullCertificate(rawHtmlMode ? rawHtmlCode : editorRef.current?.innerHTML ?? internalHtmlRef.current, {
      bgImage: "",
    });
  };

  const updateCardBgColor = (color) => {
    setBgColor(color);
    emitFullCertificate(rawHtmlMode ? rawHtmlCode : editorRef.current?.innerHTML ?? internalHtmlRef.current, {
      bgColor: color,
    });
  };

  const insertFxPlaceholder = (param) => {
    setShowFxMenu(false);
    if (disabled || rawHtmlMode) return;
    const spanHtml = `<span class="vshield-fx">${param.code}</span>&nbsp;`;
    if (restoreSelection()) {
      document.execCommand("insertHTML", false, spanHtml);
      synchroniseEditorValue();
      return;
    }
    const [item] = insertCanvasItem(
      `<div class="${ITEM_CLASS}" data-type="text" style="display:inline-block;padding:4px 6px;font-size:14px;">${spanHtml}</div>`,
    );
    if (item) showToast("Variable added as a text item. Double-click text to insert inline instead.", "info");
  };

  // ---------------------------------------------------------------
  // Links: add/edit/remove real URLs on text, selections, or buttons
  // ---------------------------------------------------------------
  const openLinkPopover = () => {
    if (disabled || rawHtmlMode) return;
    saveSelection();
    setShowTextColorMenu(false);

    const activeEl = activeElement?.element;
    const isEditing = Boolean(editingRef.current);
    const sel = window.getSelection();
    const hasHighlight = isEditing && sel?.rangeCount && !sel.isCollapsed && Boolean(sel.toString().trim());

    let existingAnchor = null;
    if (isEditing && sel?.rangeCount) {
      const node = sel.getRangeAt(0).startContainer;
      existingAnchor = (node.nodeType === 1 ? node : node.parentElement)?.closest("a");
      if (existingAnchor && !editorRef.current?.contains(existingAnchor)) existingAnchor = null;
    } else if (activeEl && activeEl.getAttribute("data-type") === "button") {
      existingAnchor = activeEl.querySelector("a");
    } else if (activeEl && activeEl.tagName === "A") {
      existingAnchor = activeEl;
    }

    setLinkUrl(existingAnchor?.getAttribute("href") || "https://");
    setLinkNewTab(existingAnchor ? existingAnchor.getAttribute("target") !== "_self" : true);
    setLinkText(existingAnchor ? existingAnchor.textContent || "" : "");
    setLinkNeedsText(!hasHighlight && !existingAnchor);
    setShowLinkMenu((prev) => !prev);
  };

  const applyLink = () => {
    const editor = editorRef.current;
    if (disabled || rawHtmlMode || !editor) return;
    const safeUrl = normalizeLinkUrl(linkUrl);
    if (safeUrl === null) {
      showToast("JavaScript or data:text/html links are not allowed.", "warning", "Invalid Link");
      return;
    }
    if (!safeUrl) {
      showToast("Enter a destination URL.", "warning");
      return;
    }

    const activeEl = activeElement?.element;
    // Case 1: Selected button item -> update its <a>
    if (!editingRef.current && activeEl && (activeEl.getAttribute("data-type") === "button" || activeEl.tagName === "A")) {
      const a = activeEl.tagName === "A" ? activeEl : activeEl.querySelector("a");
      if (a) {
        setAnchorProperties(a, safeUrl, linkNewTab, linkText.trim());
        setShowLinkMenu(false);
        synchroniseEditorValue();
        showToast("Button link updated.", "success");
        return;
      }
    }

    // Case 2: Editing inside a text item
    if (restoreSelection()) {
      const selection = window.getSelection();
      if (selection?.rangeCount) {
        const range = selection.getRangeAt(0);
        const insideAnchor = (
          range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement
        )?.closest("a");

        if (selection.isCollapsed && insideAnchor && editor.contains(insideAnchor)) {
          insideAnchor.setAttribute("href", safeUrl);
          if (linkNewTab) {
            insideAnchor.setAttribute("target", "_blank");
            insideAnchor.setAttribute("rel", "noopener noreferrer");
          } else {
            insideAnchor.removeAttribute("target");
            insideAnchor.removeAttribute("rel");
          }
          setShowLinkMenu(false);
          synchroniseEditorValue();
          showToast("Link updated.", "success");
          return;
        }

        if (!selection.isCollapsed && selection.toString().trim()) {
          const marker = nextUid("vshield-cert-link");
          document.execCommand("createLink", false, marker);
          editor.querySelectorAll(`a[href="${marker}"]`).forEach((a) => {
            a.setAttribute("href", safeUrl);
            if (linkNewTab) {
              a.setAttribute("target", "_blank");
              a.setAttribute("rel", "noopener noreferrer");
            }
            if (!a.style.color) a.style.color = "#2563EB";
            if (!a.style.textDecoration) a.style.textDecoration = "underline";
          });
          setShowLinkMenu(false);
          synchroniseEditorValue();
          showToast("Link applied.", "success");
          return;
        }

        // Caret collapsed, not inside an anchor -> insert new inline link at caret
        const label = (linkText.trim() || safeUrl).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
        const targetAttr = linkNewTab ? ' target="_blank" rel="noopener noreferrer"' : "";
        document.execCommand(
          "insertHTML",
          false,
          `<a href="${safeUrl.replace(/"/g, "&quot;")}"${targetAttr} style="color:#2563EB;text-decoration:underline;">${label}</a>&nbsp;`,
        );
        setShowLinkMenu(false);
        synchroniseEditorValue();
        showToast("Link inserted.", "success");
        return;
      }
    }

    // Case 3: Nothing editing -> insert a new standalone link item on the certificate
    const label = (linkText.trim() || safeUrl).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
    const targetAttr = linkNewTab ? ' target="_blank" rel="noopener noreferrer"' : "";
    insertCanvasItem(
      `<div class="${ITEM_CLASS}" data-type="text" style="display:inline-block;padding:4px 6px;font-size:12px;"><a href="${safeUrl.replace(/"/g, "&quot;")}"${targetAttr} style="color:#2563EB;text-decoration:underline;">${label}</a></div>`,
    );
    setShowLinkMenu(false);
    showToast("Link item added to certificate.", "success");
  };

  const unlinkSelectedText = () => {
    setShowLinkMenu(false);
    if (disabled || rawHtmlMode) return;
    if (!restoreSelection()) {
      showToast("Double-click the text containing the link first.", "info");
      return;
    }
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    if (selection.isCollapsed) {
      const at = selection.getRangeAt(0).startContainer;
      const link = (at.nodeType === 1 ? at : at.parentElement)?.closest("a");
      if (!link || !editorRef.current?.contains(link)) {
        showToast("Place the caret inside a link, or highlight it, to remove.", "info");
        return;
      }
      const range = document.createRange();
      range.selectNode(link);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    document.execCommand("unlink");
    synchroniseEditorValue();
    showToast("Link removed.", "success");
  };

  // ---------------------------------------------------------------
  // HTML <-> Visual <-> HTML
  // ---------------------------------------------------------------
  const handleToggleCodeMode = () => {
    if (disabled) return;
    if (!rawHtmlMode) {
      stopEditing();
      setActiveElement(null);
      setPickedBlocks([]);
      const currentHtml = stripEditorAttributes(editorRef.current?.innerHTML ?? internalHtmlRef.current ?? "");
      internalHtmlRef.current = currentHtml;
      setRawHtmlCode(currentHtml);
      setRawHtmlMode(true);
      return;
    }

    // Switching HTML -> Visual: support both .vshield-page HTML and pasted full .cert-card / plain HTML
    let nextBody = rawHtmlCode;
    let nextStyles = {};
    if (/<(?:!doctype|html|body)\b|class\s*=\s*['"][^'"]*\bcert-(?:card|container)\b/i.test(rawHtmlCode)) {
      const parsed = parseCertificateHtml(rawHtmlCode);
      nextBody = parsed.bodyHtml;
      nextStyles = {
        bgColor: parsed.bgColor || bgColor,
        bgImage: parsed.bgImage ?? bgImage,
      };
      setBgColor(nextStyles.bgColor);
      setBgImage(nextStyles.bgImage);
    }
    const laidOut = ensureCertificatePageHtml(nextBody);
    internalHtmlRef.current = laidOut;
    setRawHtmlCode(laidOut);
    emitChange(laidOut, nextStyles);
    setRawHtmlMode(false);
  };

  const handleRawHtmlCode = (updatedHtml) => {
    setRawHtmlCode(updatedHtml);
    typingRef.current = true;
    emitChange(updatedHtml);
  };

  const handleToggleExpand = useCallback(() => {
    if (!rawHtmlMode && editorRef.current) {
      const latest = stripEditorAttributes(editorRef.current.innerHTML);
      internalHtmlRef.current = latest;
      emitFullCertificate(latest);
    } else if (rawHtmlMode) {
      internalHtmlRef.current = rawHtmlCode;
    }
    setIsExpanded((prev) => !prev);
  }, [rawHtmlMode, rawHtmlCode, emitFullCertificate]);

  const handleClearAllCanvas = () => {
    stopEditing();
    const blank = emptyPageHtml(CERT_INNER_WIDTH, CERT_INNER_HEIGHT);
    internalHtmlRef.current = blank;
    if (editorRef.current) editorRef.current.innerHTML = blank;
    setRawHtmlCode(blank);
    setActiveElement(null);
    setPickedBlocks([]);
    emitChange(blank);
    showToast("Cleared the certificate canvas. Undo (Ctrl+Z) brings it back.", "success");
  };

  // ---------------------------------------------------------------
  // Pointer, Drag, Marquee, Resize, Layers, Groups, Align, Clipboard
  // ---------------------------------------------------------------
  const pickAt = (target) => {
    const top = topItemOf(target);
    if (!top) return null;
    const active = activeElement?.element;
    if (isGroupEl(top) && active && active !== top && top.contains(active)) {
      return partOf(top, target) || top;
    }
    return top;
  };

  const startMove = (e, items) => {
    const scale = pageScale();
    const startX = e.clientX;
    const startY = e.clientY;
    const starts = items.map((el) => ({ el, rect: readRect(el) }));
    const container = containerBoxOf(items[0]);
    const unionStart = unionRects(starts.map((s) => s.rect));
    const others = layerItems(items[0].parentElement)
      .filter((el) => !items.includes(el) && el.style.display !== "none")
      .map(readRect);
    const lines = snapLines(container, others);
    const inGroup = isGroupEl(items[0].parentElement);
    const groupAt = inGroup ? readRect(items[0].parentElement) : { left: 0, top: 0 };
    let moved = false;
    let frame = 0;

    const onMove = (ev) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_START_PX) return;
      moved = true;
      let box = { ...unionStart, left: unionStart.left + dx, top: unionStart.top + dy };
      let guides = { x: null, y: null };
      if (!ev.altKey) {
        const snapped = snapRect(box, lines, SNAP_PX / Math.max(0.25, scale));
        box = snapped.rect;
        guides = { x: snapped.guideX, y: snapped.guideY };
      }
      const onPage = clampToCertificate(
        { ...box, left: box.left + groupAt.left, top: box.top + groupAt.top },
        CERT_INNER_WIDTH,
        CERT_INNER_HEIGHT,
      );
      box = { ...box, left: onPage.left - groupAt.left, top: onPage.top - groupAt.top };
      const shiftX = box.left - unionStart.left;
      const shiftY = box.top - unionStart.top;
      starts.forEach(({ el, rect }) =>
        writeRect(el, { left: rect.left + shiftX, top: rect.top + shiftY }, { height: false }),
      );
      setSnapGuide(
        guides.x == null && guides.y == null
          ? null
          : {
              x: guides.x == null ? null : guides.x + groupAt.left,
              y: guides.y == null ? null : guides.y + groupAt.top,
            },
      );
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          setDragFrame((n) => n + 1);
        });
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      if (frame) cancelAnimationFrame(frame);
      setSnapGuide(null);
      if (moved) {
        swallowClickRef.current = true;
        synchroniseEditorValue();
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startBoxSelect = (e, additive) => {
    const sc = scrollerRef.current;
    if (!sc) return;
    const k = overlayScale();
    const toArea = (x, y) => {
      const a = sc.getBoundingClientRect();
      return { x: (x - a.left) / k + sc.scrollLeft, y: (y - a.top) / k + sc.scrollTop };
    };
    const start = toArea(e.clientX, e.clientY);
    const before = selectedItems();
    let box = null;
    const onMove = (ev) => {
      const at = toArea(ev.clientX, ev.clientY);
      if (!box && Math.hypot(at.x - start.x, at.y - start.y) < DRAG_START_PX + 1) return;
      box = {
        left: Math.min(start.x, at.x),
        top: Math.min(start.y, at.y),
        width: Math.abs(at.x - start.x),
        height: Math.abs(at.y - start.y),
      };
      setSelectBox(box);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setSelectBox(null);
      if (!box) {
        if (!additive) clearSelection();
        return;
      }
      swallowClickRef.current = true;
      const hits = layerItems(pageEl()).filter(
        (el) => el.style.display !== "none" && rectsIntersect(box, toOverlay(el.getBoundingClientRect())),
      );
      selectItems(additive ? [...before, ...hits] : hits);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleWorkspaceMouseDown = (e) => {
    swallowClickRef.current = false;
    if (rawHtmlMode || disabled || e.button !== 0) return;
    const target = e.target;
    if (target.closest?.("[data-floating-control]")) return;
    if (!editingRef.current?.contains(target)) scrollerRef.current?.focus({ preventScroll: true });

    if (editingRef.current && editingRef.current.contains(target)) return;
    if (editingRef.current) stopEditing();

    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const item = pickAt(target);
    if (!item) {
      e.preventDefault();
      startBoxSelect(e, additive);
      return;
    }
    e.preventDefault();
    const current = selectedItems();
    if (additive) {
      const sameLevel = current.every((el) => el.parentElement === item.parentElement);
      const next = current.includes(item)
        ? current.filter((el) => el !== item)
        : sameLevel
          ? [...current, item]
          : [item];
      selectItems(next);
      swallowClickRef.current = true;
      return;
    }
    const moving = current.includes(item) && current.length > 1 ? current : [item];
    if (!(current.length === 1 && current[0] === item)) selectItems(moving);
    startMove(e, moving);
  };

  const handleCanvasClick = (e) => {
    if (e.target.closest?.("a") && editorRef.current?.contains(e.target)) e.preventDefault();
    if (swallowClickRef.current) swallowClickRef.current = false;
  };

  const handleCanvasDoubleClick = (e) => {
    if (rawHtmlMode || disabled) return;
    if (e.target.closest?.("[data-floating-control]")) return;
    const top = topItemOf(e.target);
    if (!top) return;
    const active = activeElement?.element;
    if (isGroupEl(top) && (active === top || !active || !top.contains(active))) {
      const part = partOf(top, e.target);
      if (part) {
        selectCanvasItem(part);
        return;
      }
    }
    const item = isGroupEl(top) ? partOf(top, e.target) || top : top;
    if (hasText(item)) {
      selectCanvasItem(item);
      startEditing(item, { x: e.clientX, y: e.clientY });
    }
  };

  const startResizeItem = (e, handle) => {
    const el = activeElement?.element;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const scale = pageScale();
    const startX = e.clientX;
    const startY = e.clientY;
    const start = readRect(el);
    const isGroup = isGroupEl(el);
    const parts = isGroup ? layerItems(el).map((p) => ({ p, rect: readRect(p) })) : [];
    const innerImg = isGroup ? null : el.querySelector("img");
    const isImage = !isGroup && (el.getAttribute("data-type") === "image" || el.tagName === "IMG");
    const innerA = !isGroup && el.getAttribute("data-type") === "button" ? el.querySelector("a") : null;
    const groupAt = isGroupEl(el.parentElement) ? readRect(el.parentElement) : { left: 0, top: 0 };

    const onMove = (ev) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      let next = resizeRect(start, handle, dx, dy, { keepRatio: ev.shiftKey || isImage });
      const maxWidth = CERT_INNER_WIDTH - (next.left + groupAt.left);
      const maxHeight = CERT_INNER_HEIGHT - (next.top + groupAt.top);
      if (next.left + groupAt.left < 0) next = { ...next, width: next.width + next.left + groupAt.left, left: -groupAt.left };
      if (next.width > maxWidth) next = { ...next, width: Math.max(16, maxWidth) };
      if (next.top + groupAt.top < 0) next = { ...next, height: next.height + next.top + groupAt.top, top: -groupAt.top };
      if (next.height > maxHeight) next = { ...next, height: Math.max(12, maxHeight) };
      writeRect(el, next);
      if (isGroup) {
        parts.forEach(({ p, rect }) => writeRect(p, scaleIntoGroup(rect, start, next)));
      } else if (innerImg) {
        innerImg.style.width = "100%";
        innerImg.style.height = "100%";
        innerImg.style.objectFit = innerImg.style.objectFit || "cover";
      } else if (innerA) {
        innerA.style.width = "100%";
        innerA.style.height = "100%";
        innerA.style.boxSizing = "border-box";
        innerA.style.display = "flex";
        innerA.style.alignItems = "center";
        innerA.style.justifyContent = "center";
      }
      setActiveElement((prev) => (prev?.element === el ? { ...prev, width: next.width, height: next.height } : prev));
      setAspectRatioText(calculateAspectRatio(next.width, next.height));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      synchroniseEditorValue();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const setItemBox = (field, typed) => {
    const el = activeElement?.element;
    const value = fromUnit(typed, lengthUnit);
    if (!el || value == null) return;
    const r = readRect(el);
    const groupAt = isGroupEl(el.parentElement) ? readRect(el.parentElement) : { left: 0, top: 0 };
    let next = { ...r, [{ x: "left", y: "top", w: "width", h: "height" }[field]]: value };
    if (field === "x") next.left = value - groupAt.left;
    if (field === "y") next.top = value - groupAt.top;
    const onPage = clampToCertificate(
      { ...next, left: next.left + groupAt.left, top: next.top + groupAt.top },
      CERT_INNER_WIDTH,
      CERT_INNER_HEIGHT,
    );
    next = { ...onPage, left: onPage.left - groupAt.left, top: onPage.top - groupAt.top };
    if (isGroupEl(el)) {
      layerItems(el).forEach((p) => writeRect(p, scaleIntoGroup(readRect(p), r, next)));
    }
    writeRect(el, next, { height: field === "h" || isGroupEl(el) || Boolean(el.style.height && el.style.height !== "auto") });
    synchroniseEditorValue();
    selectCanvasItem(el);
  };

  const nudgeSelection = useCallback(
    (dx, dy) => {
      const items = selectedItems();
      if (!items.length) return;
      const box = unionRects(items.map(readRect));
      const groupAt = isGroupEl(items[0].parentElement) ? readRect(items[0].parentElement) : { left: 0, top: 0 };
      const onPage = clampToCertificate(
        { ...box, left: box.left + dx + groupAt.left, top: box.top + dy + groupAt.top },
        CERT_INNER_WIDTH,
        CERT_INNER_HEIGHT,
      );
      const sx = onPage.left - groupAt.left - box.left;
      const sy = onPage.top - groupAt.top - box.top;
      items.forEach((el) => {
        const r = readRect(el);
        writeRect(el, { left: r.left + sx, top: r.top + sy }, { height: false });
      });
      synchroniseEditorValue();
      setDragFrame((n) => n + 1);
    },
    [selectedItems, synchroniseEditorValue],
  );

  const changeLayer = useCallback(
    (op, items = selectedItems()) => {
      if (!items.length) return;
      const parent = items[0].parentElement;
      const same = items.filter((el) => el.parentElement === parent);
      const order = layerItems(parent);
      const next = moveLayers(order, same, op);
      if (next.every((el, i) => el === order[i])) {
        showToast(op === "forward" || op === "front" ? "Already at the front." : "Already at the back.", "info");
        return;
      }
      next.forEach((el) => parent.appendChild(el));
      renumberLayers(parent);
      synchroniseEditorValue();
    },
    [selectedItems, showToast, synchroniseEditorValue],
  );

  const groupSelection = useCallback(() => {
    const page = pageEl();
    const items = selectedItems();
    if (items.length < 2) {
      showToast("Select two or more items to group (Ctrl+click or drag a marquee).", "warning", "Nothing To Group");
      return;
    }
    if (items.some((el) => el.parentElement !== page)) {
      showToast("Parts of a group cannot be grouped again.", "warning", "Not Grouped");
      return;
    }
    if (items.some(isGroupEl)) {
      showToast("A group cannot hold another group.", "warning", "Not Grouped");
      return;
    }
    stopEditing();
    const order = layerItems(page);
    const members = order.filter((el) => items.includes(el));
    const box = unionRects(members.map(readRect));
    const group = document.createElement("div");
    group.className = `${ITEM_CLASS} ${GROUP_CLASS}`;
    group.setAttribute("data-type", "group");
    group.id = nextUid("grp");
    writeRect(group, box);
    const front = members[members.length - 1];
    page.insertBefore(group, front.nextSibling);
    members.forEach((el) => {
      const r = readRect(el);
      group.appendChild(el);
      writeRect(el, { left: r.left - box.left, top: r.top - box.top }, { height: false });
    });
    renumberLayers(group);
    renumberLayers(page);
    synchroniseEditorValue();
    selectCanvasItem(group);
    showToast("Grouped. Double-click a part to edit it.", "success");
  }, [selectedItems, showToast, stopEditing, synchroniseEditorValue, selectCanvasItem]);

  const ungroupSelection = useCallback(
    (groupEl) => {
      const page = pageEl();
      const group =
        groupEl ||
        selectedItems().find(isGroupEl) ||
        (isGroupEl(activeElement?.element?.parentElement) ? activeElement.element.parentElement : null);
      if (!group || group.parentElement !== page) return;
      stopEditing();
      const g = readRect(group);
      const parts = layerItems(group);
      parts.forEach((p) => {
        const r = readRect(p);
        page.insertBefore(p, group);
        writeRect(p, { left: r.left + g.left, top: r.top + g.top }, { height: false });
      });
      group.remove();
      renumberLayers(page);
      synchroniseEditorValue();
      selectItems(parts);
      showToast("Ungrouped.", "success");
    },
    [activeElement, selectItems, selectedItems, showToast, stopEditing, synchroniseEditorValue],
  );

  const alignSelection = (mode) => {
    const items = selectedItems();
    if (!items.length) return;
    const rects = items.map(readRect);
    const bounds = items.length === 1 ? containerBoxOf(items[0]) : unionRects(rects);
    alignRects(rects, mode, bounds).forEach((r, i) => writeRect(items[i], r, { height: false }));
    synchroniseEditorValue();
    setDragFrame((n) => n + 1);
  };

  const distributeSelection = (axis) => {
    const items = selectedItems();
    if (items.length < 3) {
      showToast("Select three or more items to space them evenly.", "info");
      return;
    }
    distributeRects(items.map(readRect), axis).forEach((r, i) => writeRect(items[i], r, { height: false }));
    synchroniseEditorValue();
    setDragFrame((n) => n + 1);
  };

  const freshIds = (root) => {
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    if (root.id) root.id = `dup-${stamp}`;
    root.querySelectorAll("[id]").forEach((el, i) => {
      el.id = `dup-${stamp}-${i}`;
    });
  };

  const placeCopies = useCallback((sources, parent, offset = 16) => {
    const copies = sources.map((src) => {
      const copy = src.cloneNode(true);
      copy.removeAttribute("contenteditable");
      freshIds(copy);
      parent.appendChild(copy);
      const r = readRect(src);
      const groupAt = isGroupEl(parent) ? readRect(parent) : { left: 0, top: 0 };
      const onPage = clampToCertificate(
        { ...r, left: r.left + offset + groupAt.left, top: r.top + offset + groupAt.top },
        CERT_INNER_WIDTH,
        CERT_INNER_HEIGHT,
      );
      writeRect(copy, { left: onPage.left - groupAt.left, top: onPage.top - groupAt.top }, { height: false });
      return copy;
    });
    renumberLayers(parent);
    return copies;
  }, []);

  const duplicateActiveItem = useCallback(() => {
    const items = selectedItems();
    if (!items.length) return;
    stopEditing();
    const copies = placeCopies(items, items[0].parentElement);
    synchroniseEditorValue();
    selectItems(copies);
  }, [placeCopies, selectItems, selectedItems, stopEditing, synchroniseEditorValue]);

  const deleteActiveItem = useCallback(() => {
    const items = selectedItems();
    if (!items.length) return;
    stopEditing();
    items.forEach((el) => el.remove());
    clearSelection();
    synchroniseEditorValue();
  }, [clearSelection, selectedItems, stopEditing, synchroniseEditorValue]);

  const copyItemsToClipboard = (event, { cut = false } = {}) => {
    const items = selectedItems();
    if (!items.length) return false;
    const html = `<div ${ITEM_COPY_MARK}="1">${items.map((el) => el.outerHTML).join("")}</div>`;
    itemClipboardRef.current = html;
    event.clipboardData?.setData("text/html", html);
    event.clipboardData?.setData("text/plain", items.map((el) => el.textContent.trim()).join("\n"));
    event.preventDefault();
    if (cut) {
      items.forEach((el) => el.remove());
      clearSelection();
      synchroniseEditorValue();
    }
    showToast(`${items.length === 1 ? "Item" : `${items.length} items`} ${cut ? "cut" : "copied"}.`, "success");
    return true;
  };

  const pasteCopiedItems = (html) => {
    const page = pageEl();
    if (!page) return;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const holder = doc.querySelector(`[${ITEM_COPY_MARK}]`);
    if (!holder) return;
    pasteCountRef.current += 1;
    const sources = Array.from(holder.children).filter((n) => n.classList.contains(ITEM_CLASS));
    const staged = sources.map((n) => {
      const el = document.importNode(n, true);
      el.style.visibility = "hidden";
      page.appendChild(el);
      return el;
    });
    const copies = placeCopies(staged, page, 16 * pasteCountRef.current);
    staged.forEach((el) => el.remove());
    copies.forEach((el) => {
      el.style.visibility = "";
    });
    renumberLayers(page);
    synchroniseEditorValue();
    selectItems(copies);
  };

  const handlePaste = (event) => {
    if (disabled || rawHtmlMode) return;
    const clipboardData = event.clipboardData;
    if (!clipboardData) return;
    const htmlContent = clipboardData.getData("text/html");
    const plainText = clipboardData.getData("text/plain");
    event.preventDefault();

    if (htmlContent && htmlContent.includes(ITEM_COPY_MARK)) {
      pasteCopiedItems(htmlContent);
      return;
    }
    const cleaned = htmlContent ? cleanPastedHtml(htmlContent) : "";
    if (restoreSelection()) {
      if (cleaned) document.execCommand("insertHTML", false, cleaned);
      else if (plainText) document.execCommand("insertHTML", false, plainTextToHtml(plainText));
      synchroniseEditorValue();
      return;
    }
    const file = Array.from(clipboardData.files || []).find((f) => /^image\//.test(f.type));
    if (file) {
      insertPictureFile(file);
      return;
    }
    const content = cleaned || (plainText ? plainTextToHtml(plainText) : "");
    if (!content) return;
    insertCanvasItem(
      `<div class="${ITEM_CLASS}" data-type="text" style="display:block;width:${Math.min(480, CERT_INNER_WIDTH - 60)}px;padding:4px 6px;font-size:14px;line-height:1.5;color:#1E293B;">${content}</div>`,
    );
  };

  // ---------------------------------------------------------------
  // Item properties (padding, colour, border, shadow, corners, alt)
  // ---------------------------------------------------------------
  const styledPart = (el) => {
    const type = el.getAttribute("data-type");
    if (type === "button") return el.querySelector("a") || el;
    return el;
  };

  const readItemPadding = (el) => {
    if (!el || isGroupEl(el)) return 0;
    return Math.round(parseFloat(window.getComputedStyle(styledPart(el)).paddingTop) || 0);
  };

  const setItemPadding = (typed) => {
    const el = activeElement?.element;
    const value = fromUnit(typed, lengthUnit);
    if (!el || value == null) return;
    const part = styledPart(el);
    part.style.padding = `${Math.max(0, value)}px`;
    part.style.boxSizing = "border-box";
    synchroniseEditorValue();
    selectCanvasItem(el);
  };

  const activePicture = () => {
    const el = activeElement?.element;
    if (!el || isGroupEl(el)) return null;
    return el.tagName === "IMG" ? el : el.querySelector("img");
  };

  const setPictureAlt = (alt) => {
    const img = activePicture();
    if (!img) return;
    img.setAttribute("alt", alt);
    synchroniseEditorValue();
  };

  const updateActiveItemColor = (newColor) => {
    const target = styleTargetOf(activeElement?.element);
    if (!target) return;
    target.style.backgroundColor = newColor;
    setActiveElement((prev) => (prev ? { ...prev, color: newColor } : null));
    synchroniseEditorValue();
  };

  const handleEyedropperForObject = async () => {
    if (!window.EyeDropper) {
      showToast("EyeDropper is not supported in this browser.", "warning");
      return;
    }
    try {
      const eyeDropper = new window.EyeDropper();
      const result = await eyeDropper.open();
      if (result?.sRGBHex) updateActiveItemColor(result.sRGBHex);
    } catch {
      /* canceled */
    }
  };

  const updateActiveItemShadow = (shadowValue) => {
    const target = styleTargetOf(activeElement?.element);
    if (!target) return;
    target.style.boxShadow = shadowValue;
    setShowShadowMenu(false);
    synchroniseEditorValue();
  };

  const updateActiveItemBorder = (styleType, widthValue, colorValue) => {
    const target = styleTargetOf(activeElement?.element);
    if (!target) return;
    // Always write explicit borderStyle + borderWidth + borderColor inline so borders
    // render identically in preview iframes and PDF exports (outside Tailwind's reset).
    if (styleType !== undefined) {
      target.style.borderStyle = styleType;
      if (styleType === "none") {
        target.style.borderWidth = "0px";
      } else {
        if (!target.style.borderWidth || target.style.borderWidth === "0px") {
          target.style.borderWidth = "2px";
        }
        if (!target.style.borderColor) {
          target.style.borderColor = "#0F172A";
        }
      }
    }
    if (widthValue !== undefined) {
      target.style.borderWidth = widthValue;
      if (widthValue === "0px") {
        target.style.borderStyle = "none";
      } else {
        if (!target.style.borderStyle || target.style.borderStyle === "none") {
          target.style.borderStyle = "solid";
        }
        if (!target.style.borderColor) {
          target.style.borderColor = "#0F172A";
        }
      }
    }
    if (colorValue !== undefined) {
      target.style.borderColor = colorValue;
      if (!target.style.borderStyle || target.style.borderStyle === "none") {
        target.style.borderStyle = "solid";
      }
      if (!target.style.borderWidth || target.style.borderWidth === "0px") {
        target.style.borderWidth = "2px";
      }
    }
    synchroniseEditorValue();
  };

  const CORNER_PROP = {
    tl: "borderTopLeftRadius",
    tr: "borderTopRightRadius",
    br: "borderBottomRightRadius",
    bl: "borderBottomLeftRadius",
  };
  const CORNERS = ["tl", "tr", "br", "bl"];
  const SIDE_CORNERS = {
    top: ["tl", "tr"],
    right: ["tr", "br"],
    bottom: ["br", "bl"],
    left: ["bl", "tl"],
  };

  const radiusTargets = (el) => {
    const out = [el];
    const inner =
      (el.getAttribute("data-type") === "button" && el.querySelector("a")) ||
      (el.tagName === "IMG" ? null : el.querySelector(":scope > img"));
    if (inner) out.push(inner);
    return out;
  };

  const cornerRadiusOf = (corner) => {
    if (!activeElement?.element) return 0;
    const targets = radiusTargets(activeElement.element);
    const probe = targets[targets.length - 1];
    return Math.round(parseFloat(window.getComputedStyle(probe)[CORNER_PROP[corner]]) || 0);
  };

  const applyCorners = (map) => {
    if (!activeElement?.element) return;
    radiusTargets(activeElement.element).forEach((t) => {
      Object.entries(map).forEach(([corner, px]) => {
        t.style[CORNER_PROP[corner]] = `${Math.max(0, Math.round(px))}px`;
      });
    });
    setActiveElement((prev) => (prev ? { ...prev, borderRadius: undefined } : null));
    setDragFrame((n) => n + 1);
    synchroniseEditorValue();
  };

  const toggleCorner = (corner) => applyCorners({ [corner]: cornerRadiusOf(corner) > 0 ? 0 : cornerAmount });
  const roundOnlySide = (side) =>
    applyCorners(Object.fromEntries(CORNERS.map((c) => [c, SIDE_CORNERS[side].includes(c) ? cornerAmount : 0])));
  const setAllCorners = (px) => applyCorners(Object.fromEntries(CORNERS.map((c) => [c, px])));

  const updateActiveItemRoundedness = (radiusValue, closeMenu = false) => {
    if (!activeElement?.element) return;
    radiusTargets(activeElement.element).forEach((t) => {
      t.style.borderRadius = radiusValue;
    });
    setActiveElement((prev) => (prev ? { ...prev, borderRadius: radiusValue } : null));
    if (closeMenu) setShowRoundedMenu(false);
    synchroniseEditorValue();
  };

  // ---------------------------------------------------------------
  // Keyboard shortcuts & Clipboard listeners
  // ---------------------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (previewDoc) setPreviewDoc(null);
        else if (showShortcuts) setShowShortcuts(false);
        else if (showLinkMenu || showTextColorMenu || showFxMenu || showShapeMenu || showCanvasBgMenu) {
          setShowLinkMenu(false);
          setShowTextColorMenu(false);
          setShowFxMenu(false);
          setShowShapeMenu(false);
          setShowCanvasBgMenu(false);
        } else if (editingRef.current) {
          const el = editingRef.current;
          stopEditing();
          selectCanvasItem(el);
          scrollerRef.current?.focus({ preventScroll: true });
        } else if (isGroupEl(activeElement?.element?.parentElement)) {
          selectCanvasItem(activeElement.element.parentElement);
        } else if (pickedBlocks.length || activeElement?.element) {
          clearSelection();
        } else if (isExpanded) {
          handleToggleExpand();
        } else if (onCloseRequest) {
          onCloseRequest();
        }
        return;
      }
      if (rawHtmlMode) return;
      const focus = document.activeElement;
      const inEditor =
        workspaceRef.current?.contains(focus) ||
        ((activeElement?.element || pickedBlocks.length) && (focus === document.body || !focus));
      if (!inEditor) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const typing = Boolean(editingRef.current) || ["INPUT", "TEXTAREA", "SELECT"].includes(focus?.tagName);

      if (ctrl && key === "z" && !["INPUT", "TEXTAREA", "SELECT"].includes(focus?.tagName)) {
        e.preventDefault();
        stopEditing();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (ctrl && key === "y" && !["INPUT", "TEXTAREA", "SELECT"].includes(focus?.tagName)) {
        e.preventDefault();
        stopEditing();
        handleRedo();
        return;
      }
      if (ctrl && key === "k" && editingRef.current) {
        e.preventDefault();
        openLinkPopover();
        return;
      }
      if (typing) return;

      const selected = selectedItems();
      if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts((open) => !open);
        return;
      }
      if (ctrl && key === "a") {
        e.preventDefault();
        selectItems(layerItems(pageEl()).filter((el) => el.style.display !== "none"));
        return;
      }
      if (ctrl && key === "g") {
        e.preventDefault();
        if (e.shiftKey) ungroupSelection();
        else groupSelection();
        return;
      }
      if (!selected.length) return;
      if (ctrl && key === "d") {
        e.preventDefault();
        duplicateActiveItem();
        return;
      }
      if (ctrl && (e.key === "]" || e.key === "}" || e.code === "BracketRight")) {
        e.preventDefault();
        changeLayer(e.shiftKey ? "front" : "forward");
        return;
      }
      if (ctrl && (e.key === "[" || e.key === "{" || e.code === "BracketLeft")) {
        e.preventDefault();
        changeLayer(e.shiftKey ? "back" : "backward");
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        nudgeSelection(
          e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
          e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0,
        );
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteActiveItem();
        return;
      }
      if ((e.key === "Enter" || e.key === "F2") && selected.length === 1 && hasText(selected[0])) {
        e.preventDefault();
        startEditing(selected[0]);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  useEffect(() => {
    const ownsEvent = () =>
      !rawHtmlMode &&
      !disabled &&
      !editingRef.current &&
      (activeElement?.element || pickedBlocks.length) &&
      !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName) &&
      (workspaceRef.current?.contains(document.activeElement) || document.activeElement === document.body);
    const onCopy = (e) => {
      if (ownsEvent()) copyItemsToClipboard(e);
    };
    const onCut = (e) => {
      if (ownsEvent()) copyItemsToClipboard(e, { cut: true });
    };
    const onPaste = (e) => {
      if (e.defaultPrevented || !ownsEvent() || workspaceRef.current?.contains(e.target)) return;
      const html = e.clipboardData?.getData("text/html") || "";
      if (!html.includes(ITEM_COPY_MARK)) return;
      e.preventDefault();
      pasteCopiedItems(html);
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  });

  // ---------------------------------------------------------------
  // Selection Pane helpers
  // ---------------------------------------------------------------
  const ITEM_TYPE_LABELS = {
    group: "Group",
    card: "Card",
    text: "Text",
    button: "Button",
    image: "Picture",
    shape: "Shape",
    element: "Element",
  };

  const itemKey = (el) => {
    if (!itemKeysRef.current.has(el)) {
      itemKeyCountRef.current += 1;
      itemKeysRef.current.set(el, `cert-item-${itemKeyCountRef.current}`);
    }
    return itemKeysRef.current.get(el);
  };

  const itemType = (el) => ITEM_TYPE_LABELS[el.getAttribute("data-type")] || "Element";

  const itemName = (el) => {
    const named = el.getAttribute("data-item-name");
    if (named) return named;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    const alt = el.querySelector?.("img")?.getAttribute("alt") || "";
    const label = isGroupEl(el) ? "" : text || alt;
    return label ? (label.length > 30 ? `${label.slice(0, 28)}...` : label) : itemType(el);
  };

  const toggleHidden = (el) => {
    const hidden = el.getAttribute("data-hidden") === "true";
    if (hidden) {
      el.removeAttribute("data-hidden");
      el.style.display = el.getAttribute("data-display") || "";
      el.removeAttribute("data-display");
    } else {
      el.setAttribute("data-hidden", "true");
      if (el.style.display && el.style.display !== "none") el.setAttribute("data-display", el.style.display);
      el.style.display = "none";
      if (selectedItems().includes(el)) clearSelection();
    }
    synchroniseEditorValue();
  };

  const setAllHidden = (hide) => {
    const page = pageEl();
    if (!page) return;
    const all = layerItems(page).flatMap((el) => [el, ...(isGroupEl(el) ? layerItems(el) : [])]);
    all.forEach((el) => {
      if ((el.getAttribute("data-hidden") === "true") !== hide) toggleHidden(el);
    });
  };

  const saveItemName = () => {
    if (!renamingItem) return;
    const name = renamingItem.name.trim();
    if (name) renamingItem.el.setAttribute("data-item-name", name);
    else renamingItem.el.removeAttribute("data-item-name");
    setRenamingItem(null);
    synchroniseEditorValue();
  };

  const selectFromPane = (el, e) => {
    stopEditing();
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      const current = selectedItems();
      const next = current.includes(el)
        ? current.filter((x) => x !== el)
        : current.every((x) => x.parentElement === el.parentElement)
          ? [...current, el]
          : [el];
      selectItems(next);
      return;
    }
    if (el.getAttribute("data-hidden") === "true") {
      showToast("That item is hidden. Click its eye icon to show it.", "info");
      return;
    }
    selectCanvasItem(el);
  };

  const dropPaneItem = (target, inFront) => {
    const moved = draggedItemRef.current;
    draggedItemRef.current = null;
    setDropTargetEl(null);
    if (!moved || !target || moved === target || moved.contains(target)) return;
    const toParent = target.parentElement;
    if (isGroupEl(toParent) && isGroupEl(moved)) {
      showToast("A group cannot go inside another group.", "warning", "Not Moved");
      return;
    }
    const onPage = pageRectOf(moved);
    const fromParent = moved.parentElement;
    toParent.insertBefore(moved, inFront ? target.nextSibling : target);
    const at = isGroupEl(toParent) ? readRect(toParent) : { left: 0, top: 0 };
    writeRect(moved, { left: onPage.left - at.left, top: onPage.top - at.top }, { height: false });
    renumberLayers(toParent);
    if (fromParent !== toParent) renumberLayers(fromParent);
    synchroniseEditorValue();
    selectCanvasItem(moved);
  };

  // ---------------------------------------------------------------
  // Sub-renders
  // ---------------------------------------------------------------
  const subtleToolbarBtnClass = `
    flex h-6 px-1.5 items-center gap-1 justify-center rounded border
    border-white/10 dark:border-black/10 bg-[#181A20] dark:bg-white
    text-slate-300 dark:text-slate-800 hover:bg-white/10 dark:hover:bg-slate-100
    hover:text-white dark:hover:text-black transition-colors cursor-pointer text-[8.5px] font-bold shadow-xs flex-shrink-0
    disabled:cursor-not-allowed disabled:opacity-40 select-none
  `;

  const renderSharedTools = () => (
    <>
      <button
        type="button"
        disabled={disabled || rawHtmlMode || !historyState.canUndo}
        onClick={handleUndo}
        className="p-1 rounded hover:bg-white/10 cursor-pointer text-slate-300 dark:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
        title="Undo (Ctrl+Z)"
      >
        <RotateCcw className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode || !historyState.canRedo}
        onClick={handleRedo}
        className="p-1 rounded hover:bg-white/10 cursor-pointer text-slate-300 dark:text-slate-800 disabled:opacity-30 disabled:cursor-not-allowed flex-shrink-0"
        title="Redo (Ctrl+Y)"
      >
        <RotateCw className="h-3 w-3" />
      </button>

      <div className="h-3.5 w-px bg-white/20 flex-shrink-0" />

      <select
        value={["p", "h1", "h2", "h3", "h4", "blockquote", "pre"].includes(textFormat.block) ? `<${textFormat.block}>` : "<p>"}
        disabled={disabled || rawHtmlMode}
        onMouseDown={saveSelection}
        onChange={(event) => {
          runCommand("formatBlock", event.target.value);
          setTextFormat((prev) => ({ ...prev, block: event.target.value.replace(/[<>]/g, "") }));
        }}
        className="px-1 py-0.5 rounded bg-[#181A20] dark:bg-white text-white dark:text-black border-white/20 dark:border-black/20 text-[8.5px] font-bold border outline-none cursor-pointer flex-shrink-0 max-w-[66px]"
        title="Paragraph format"
      >
        <option value="<p>">Paragraph</option>
        <option value="<h1>">Heading 1</option>
        <option value="<h2>">Heading 2</option>
        <option value="<h3>">Heading 3</option>
        <option value="<h4>">Heading 4</option>
        <option value="<blockquote>">Quote</option>
        <option value="<pre>">Code</option>
      </select>

      <select
        value={
          FONT_OPTIONS.find((f) => firstFontFamily(f.value).toLowerCase() === textFormat.font.toLowerCase())?.value ||
          (textFormat.font ? "__current" : FONT_OPTIONS[0].value)
        }
        disabled={disabled || rawHtmlMode}
        onMouseDown={saveSelection}
        onChange={(event) => {
          if (event.target.value !== "__current") applyFontFamily(event.target.value);
        }}
        className="px-1 py-0.5 rounded bg-[#181A20] dark:bg-white text-white dark:text-black border-white/20 dark:border-black/20 text-[8.5px] font-bold border outline-none cursor-pointer max-w-[74px] flex-shrink-0"
        title="Font family"
      >
        {textFormat.font &&
          !FONT_OPTIONS.some((f) => firstFontFamily(f.value).toLowerCase() === textFormat.font.toLowerCase()) && (
            <option value="__current">{textFormat.font}</option>
          )}
        {FONT_OPTIONS.map((f) => (
          <option key={f.label} value={f.value}>
            {f.label}
          </option>
        ))}
      </select>

      <select
        value={textFormat.size ? String(textFormat.size) : ""}
        disabled={disabled || rawHtmlMode}
        onMouseDown={saveSelection}
        onChange={(event) => applyFontSizePx(Number(event.target.value))}
        className="px-1 py-0.5 rounded bg-[#181A20] dark:bg-white text-white dark:text-black border-white/20 dark:border-black/20 text-[8.5px] font-bold border outline-none cursor-pointer flex-shrink-0 max-w-[46px]"
        title="Font size (px)"
      >
        {textFormat.size && !FONT_SIZES_PX.includes(textFormat.size) && (
          <option value={String(textFormat.size)}>{textFormat.size}px</option>
        )}
        {!textFormat.size && <option value="">Size</option>}
        {FONT_SIZES_PX.map((px) => (
          <option key={px} value={String(px)}>
            {px}px
          </option>
        ))}
      </select>

      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("bold")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Bold"
      >
        <Bold className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("italic")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Italic"
      >
        <Italic className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("underline")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Underline"
      >
        <Underline className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("strikeThrough")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Strikethrough"
      >
        <Strikethrough className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("removeFormat")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-slate-400 hover:text-white dark:text-black flex-shrink-0"
        title="Clear formatting"
      >
        <RemoveFormatting className="h-3 w-3" />
      </button>

      {/* Text colour & highlight */}
      <div ref={textColorMenuRef} className="relative flex-shrink-0">
        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => {
            setShowTextColorMenu((open) => !open);
            setShowLinkMenu(false);
          }}
          className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0 disabled:opacity-40"
          title="Text colour and highlight"
        >
          <Baseline className="h-3 w-3" />
        </button>
        {showTextColorMenu && (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className="absolute left-0 top-full z-[9999] mt-1 flex w-48 flex-col gap-1.5 rounded-xl border border-white/20 bg-[#1A1C23] p-2 text-left shadow-2xl"
          >
            <span className="text-[7.5px] font-mono-tech font-bold uppercase text-slate-400">Text colour</span>
            <div className="grid grid-cols-6 gap-1">
              {[...PRESET_COLORS, "#0563C1", "#64748B"].map((c) => (
                <button
                  key={`fg-${c}`}
                  type="button"
                  onClick={() => applyTextColour(c)}
                  style={{ backgroundColor: c }}
                  className="h-4 w-4 rounded border border-white/30 hover:scale-110 transition-transform cursor-pointer"
                  title={c}
                />
              ))}
            </div>
            <label className="flex items-center justify-between text-[8.5px] text-slate-300">
              Custom
              <input
                type="color"
                onChange={(e) => applyTextColour(e.target.value)}
                className="h-4 w-6 cursor-pointer rounded border border-white/20 bg-transparent"
              />
            </label>
            <span className="border-t border-white/10 pt-1.5 text-[7.5px] font-mono-tech font-bold uppercase text-slate-400">
              Highlight
            </span>
            <div className="flex items-center gap-1">
              {["#FEF08A", "#BBF7D0", "#BFDBFE", "#FECACA", "#E9D5FF"].map((c) => (
                <button
                  key={`bg-${c}`}
                  type="button"
                  onClick={() => applyTextColour(c, { highlight: true })}
                  style={{ backgroundColor: c }}
                  className="h-4 w-4 rounded border border-white/30 hover:scale-110 transition-transform cursor-pointer"
                  title={`Highlight ${c}`}
                />
              ))}
              <input
                type="color"
                onChange={(e) => applyTextColour(e.target.value, { highlight: true })}
                className="h-4 w-5 cursor-pointer rounded border border-white/20 bg-transparent"
                title="Custom highlight"
              />
              <button
                type="button"
                onClick={() => applyTextColour("transparent", { highlight: true })}
                className="ml-auto rounded px-1 text-[8px] font-bold text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                None
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Links (real URLs for verification / accreditation / info) */}
      <div ref={linkMenuRef} className="relative flex-shrink-0">
        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={openLinkPopover}
          className={`p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0 disabled:opacity-40 ${
            showLinkMenu ? "ring-1 ring-blue-400" : ""
          }`}
          title="Insert or edit link (Ctrl+K)"
        >
          <LinkIcon className="h-3 w-3" />
        </button>
        {showLinkMenu && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-full z-[9999] mt-1 flex w-64 flex-col gap-2 rounded-xl border border-white/20 bg-[#1A1C23] p-2.5 text-left text-white shadow-2xl"
          >
            <span className="font-mono-tech text-[7.5px] font-bold uppercase text-slate-400">
              Certificate Link
            </span>
            {linkNeedsText && (
              <label className="flex flex-col gap-0.5 text-[8.5px] text-slate-300">
                Display text
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="Verify Certificate"
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") applyLink();
                  }}
                  className="rounded border border-white/20 bg-black/50 px-2 py-1 text-[10px] text-white outline-none focus:border-blue-400"
                />
              </label>
            )}
            <label className="flex flex-col gap-0.5 text-[8.5px] text-slate-300">
              Destination URL
              <input
                type="text"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com/verify/{{certificateId}}"
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") applyLink();
                }}
                className="rounded border border-white/20 bg-black/50 px-2 py-1 text-[10px] text-white outline-none focus:border-blue-400"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[9px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={linkNewTab}
                onChange={(e) => setLinkNewTab(e.target.checked)}
                className="accent-blue-500"
              />
              Open in new tab
            </label>
            <div className="flex items-center justify-between gap-1.5 border-t border-white/10 pt-1.5">
              <button
                type="button"
                onClick={unlinkSelectedText}
                className="flex items-center gap-1 rounded px-2 py-1 text-[8.5px] font-bold text-red-300 hover:bg-white/10 cursor-pointer"
              >
                <Unlink className="h-3 w-3" />
                Remove
              </button>
              <button
                type="button"
                onClick={applyLink}
                className="rounded-lg bg-blue-600 px-3 py-1 text-[9px] font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                Apply Link
              </button>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("insertUnorderedList")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Bulleted list"
      >
        <ListIcon className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("insertOrderedList")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Numbered list"
      >
        <ListOrdered className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("outdent")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Decrease indent"
      >
        <IndentDecrease className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runCommand("indent")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Increase indent"
      >
        <IndentIncrease className="h-3 w-3" />
      </button>

      <div className="h-3.5 w-px bg-white/20 flex-shrink-0" />

      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => alignText("left")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Align text left"
      >
        <AlignLeft className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => alignText("center")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Align text center"
      >
        <AlignCenter className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => alignText("right")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Align text right"
      >
        <AlignRight className="h-3 w-3" />
      </button>

      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => valignText("top")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Text to top of box"
      >
        <AlignVerticalJustifyStart className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => valignText("middle")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Text to middle of box"
      >
        <AlignVerticalJustifyCenter className="h-3 w-3" />
      </button>
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => valignText("bottom")}
        className="p-1 rounded hover:bg-white/10 cursor-pointer bg-[#181A20] dark:bg-white text-white dark:text-black flex-shrink-0"
        title="Text to bottom of box"
      >
        <AlignVerticalJustifyEnd className="h-3 w-3" />
      </button>

      <div className="h-3.5 w-px bg-white/20 flex-shrink-0" />

      {/* Insert Text Box */}
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onClick={insertTextBox}
        className={subtleToolbarBtnClass}
        title="Insert Text Box"
      >
        <Type className="h-3 w-3 text-slate-400 dark:text-slate-600" />
        <span>Text</span>
      </button>

      {/* Insert Shapes */}
      <div ref={shapeMenuRef} className="relative flex-shrink-0">
        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onClick={() => {
            setShowShapeMenu((p) => !p);
            setShowCanvasBgMenu(false);
          }}
          className={subtleToolbarBtnClass}
          title="Insert Shape"
        >
          <Shapes className="h-3 w-3 text-slate-400 dark:text-slate-600" />
          <span>Shapes</span>
        </button>
        {showShapeMenu && (
          <div className="absolute left-0 top-full z-[9999] mt-1 flex w-44 flex-col gap-0.5 rounded-xl border border-white/20 bg-[#1A1C23] p-1 text-left shadow-2xl">
            <span className="px-2 py-0.5 font-mono-tech text-[7.5px] font-bold uppercase text-slate-400">
              Shapes
            </span>
            {SHAPE_PRESETS.map((s) => (
              <button
                key={s.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  insertShape(s.id);
                }}
                className="flex items-center gap-2 rounded-lg p-1.5 px-2 text-left text-[9px] font-bold text-white hover:bg-white/10 cursor-pointer"
              >
                <Square className="h-2.5 w-2.5 text-amber-400" />
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Insert Picture Item */}
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onClick={() => imageInputRef.current?.click()}
        className={`h-6 w-6 flex items-center justify-center rounded text-blue-400 hover:bg-white/10 flex-shrink-0 cursor-pointer ${
          pictureBusy === "toolbar" ? "animate-pulse" : ""
        }`}
        title="Insert picture (PNG, JPEG, GIF or WebP, up to 2 MB)"
      >
        <ImageIcon className="h-3.5 w-3.5" />
      </button>

      {/* Certificate Background Image */}
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onClick={() => bgImageInputRef.current?.click()}
        className={`h-6 w-6 flex items-center justify-center rounded text-cyan-400 hover:bg-white/10 flex-shrink-0 cursor-pointer ${
          pictureBusy === "bg" ? "animate-pulse" : ""
        }`}
        title={bgImage ? "Replace certificate background image" : "Upload certificate background image"}
      >
        <UploadCloud className="h-3.5 w-3.5" />
      </button>
      {bgImage && (
        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onClick={clearBgImage}
          className="h-6 w-5 flex items-center justify-center rounded text-red-400 hover:bg-white/10 flex-shrink-0 cursor-pointer"
          title="Remove certificate background image"
        >
          <X className="h-3 w-3" />
        </button>
      )}

      {/* Certificate Background Color */}
      <div ref={canvasBgRef} className="relative flex-shrink-0">
        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onClick={() => {
            setShowCanvasBgMenu((p) => !p);
            setShowShapeMenu(false);
          }}
          className="flex h-6 px-1 items-center justify-center rounded border border-white/10 dark:border-black/10 bg-[#181A20] dark:bg-white text-slate-300 dark:text-slate-700 hover:bg-white/10 cursor-pointer"
          title="Certificate background colour"
        >
          <span className="text-[8.5px] font-bold border border-current px-0.5 rounded leading-none">BG</span>
        </button>
        {showCanvasBgMenu && (
          <div className="absolute left-0 top-full z-[9999] mt-1 flex w-44 flex-col gap-1.5 rounded-xl border border-white/20 bg-[#1A1C23] p-2 text-left shadow-2xl">
            <span className="text-[8px] font-bold uppercase text-slate-400">Certificate Background</span>
            <div className="grid grid-cols-5 gap-1">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    updateCardBgColor(c);
                    setShowCanvasBgMenu(false);
                  }}
                  style={{ backgroundColor: c }}
                  className="h-4.5 w-4.5 rounded border border-white/30 hover:scale-110 transition-transform cursor-pointer"
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/10">
              <span className="text-[8.5px] text-slate-300">Custom:</span>
              <input
                type="color"
                value={bgColor}
                onChange={(e) => updateCardBgColor(e.target.value)}
                className="h-4.5 w-6 cursor-pointer rounded border border-white/20 bg-transparent"
              />
            </div>
          </div>
        )}
      </div>

      {/* Gridlines */}
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onClick={() => setShowGridlines((prev) => !prev)}
        className={`h-6 w-6 flex items-center justify-center rounded cursor-pointer ${
          showGridlines ? "bg-white/25 text-emerald-400" : "text-slate-300 dark:text-slate-700"
        }`}
        title="Toggle Gridlines"
      >
        <Grid className="h-3 w-3" />
      </button>

      {/* Erase Canvas */}
      <button
        type="button"
        disabled={disabled || rawHtmlMode}
        onClick={handleClearAllCanvas}
        className={subtleToolbarBtnClass}
        title="Clear canvas items"
      >
        <Eraser className="h-3 w-3 text-slate-400 dark:text-slate-600" />
        <span>Erase</span>
      </button>

      {/* Certificate fx Variables */}
      <div ref={fxRef} className="relative flex-shrink-0">
        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => setShowFxMenu((p) => !p)}
          className="px-1.5 h-5 rounded-2xl bg-white dark:bg-black hover:brightness-110 text-black dark:text-white font-mono-tech text-[9px] font-bold shadow-xs flex items-center gap-0.5 cursor-pointer"
          title="Insert Certificate Variable"
        >
          <span>fx</span>
          <ChevronDown className="w-2.5 h-2.5" />
        </button>
        {showFxMenu && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="absolute left-0 top-full z-[9999] mt-1 w-60 rounded-xl border border-white/20 bg-[#1A1C23] p-1 shadow-2xl flex flex-col gap-0.5 text-left"
          >
            <span className="text-[7.5px] font-mono-tech uppercase text-slate-400 px-2 py-0.5 font-bold">
              Certificate Variables
            </span>
            {CERT_FX_PARAMETERS.map((ph) => (
              <button
                key={ph.code}
                type="button"
                onClick={() => insertFxPlaceholder(ph)}
                className="p-1.5 px-2 rounded-lg hover:bg-white/10 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <span className="text-[9px] font-mono-tech font-bold text-[#FF8595]">{ph.code}</span>
                <span className="text-[8px] text-slate-400 truncate">{ph.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );

  const renderToolbar = () => (
    <div className="relative z-30 flex w-full min-h-[34px] flex-shrink-0 flex-wrap items-start gap-x-1 gap-y-1 rounded-t-2xl border-b border-white/10 dark:border-black/10 bg-[#202127] dark:bg-white px-1.5 py-1 text-white select-none">
      <input
        type="file"
        ref={imageInputRef}
        accept="image/png, image/jpeg, image/gif, image/webp"
        onChange={handleImageUpload}
        className="hidden"
      />
      <input
        type="file"
        ref={bgImageInputRef}
        accept="image/png, image/jpeg, image/gif, image/webp"
        onChange={handleBgImageUpload}
        className="hidden"
      />
      <input
        type="file"
        ref={replaceInputRef}
        accept="image/png, image/jpeg, image/gif, image/webp"
        onChange={handlePictureReplaceFile}
        className="hidden"
      />

      <div className="flex min-w-0 flex-1 flex-wrap content-start items-center gap-[3px]">
        {rawHtmlMode ? (
          <span className="flex h-6 items-center gap-1 px-1 text-[8.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            <Code className="h-3 w-3" />
            Editing HTML source (800×500 certificate)
          </span>
        ) : (
          renderSharedTools()
        )}
      </div>

      <div className="ml-auto flex h-6 flex-shrink-0 items-center gap-[3px] self-start">
        <span className="hidden sm:inline-flex items-center px-1.5 h-5 rounded bg-white/10 dark:bg-black/10 text-[8px] font-mono-tech font-bold text-slate-300 dark:text-slate-700">
          800×500
        </span>

        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            stopEditing();
            const currentBody = rawHtmlMode
              ? rawHtmlCode
              : stripEditorAttributes(editorRef.current?.innerHTML ?? internalHtmlRef.current);
            const fullDoc = buildCertificateHtml({
              bodyHtml: currentBody,
              bgColor,
              bgImage,
            });
            setPreviewDoc(previewCertificateHtml(fullDoc));
          }}
          className={subtleToolbarBtnClass}
          title="Preview certificate with sample recipient data"
        >
          <Eye className="h-3 w-3 text-emerald-400" />
          <span>Preview</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={handleToggleCodeMode}
          className={
            rawHtmlMode
              ? "flex h-6 px-1.5 items-center gap-1 justify-center rounded border border-red-600 bg-red-600 text-white text-[8.5px] font-bold shadow-xs flex-shrink-0 cursor-pointer select-none"
              : subtleToolbarBtnClass
          }
          title="Toggle HTML / Visual mode"
        >
          <Code className={`h-3 w-3 ${rawHtmlMode ? "" : "text-slate-400 dark:text-slate-600"}`} />
          <span>{rawHtmlMode ? "Visual" : "HTML"}</span>
        </button>

        <button
          type="button"
          onClick={handleToggleExpand}
          className="p-1 rounded hover:bg-white/10 cursor-pointer text-slate-300 dark:text-slate-800 flex-shrink-0"
          title={isExpanded ? "Minimize editor" : "Expand full screen"}
        >
          {isExpanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
        </button>

        {isExpanded && (
          <button
            type="button"
            onClick={handleToggleExpand}
            className="p-1 rounded hover:bg-white/10 cursor-pointer text-slate-300 dark:text-slate-800 flex-shrink-0"
            title="Exit full-screen editor"
          >
            <X className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onClick={() => setShowShortcuts((open) => !open)}
          className={`p-1 rounded cursor-pointer flex-shrink-0 disabled:cursor-not-allowed disabled:opacity-40 ${
            showShortcuts ? "bg-white/20 text-white" : "text-slate-300 dark:text-slate-800 hover:bg-white/10"
          }`}
          title="Keyboard shortcuts (?)"
          aria-pressed={showShortcuts}
        >
          <Keyboard className="h-3 w-3" />
        </button>

        <button
          type="button"
          disabled={disabled || rawHtmlMode}
          onClick={() => setShowItemsPane((open) => !open)}
          className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded border transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
            showItemsPane
              ? "border-blue-500 bg-blue-600 text-white"
              : "border-white/15 dark:border-black/15 bg-[#181A20] dark:bg-white text-slate-200 dark:text-slate-800 hover:bg-white/15"
          }`}
          title={showItemsPane ? "Close Selection pane" : "Open Selection pane (layers & groups)"}
          aria-pressed={showItemsPane}
        >
          <Menu className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );

  const renderFloatingTextSelectionColorBar = () => {
    if (!selectionColorMenu.visible) return null;
    return (
      <div
        style={{ position: "absolute", top: `${selectionColorMenu.top}px`, left: `${selectionColorMenu.left}px`, zIndex: 60 }}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-1 bg-[#1A1C23] border border-white/20 rounded-lg p-1.5 shadow-2xl select-none"
      >
        <span className="text-[8px] font-mono-tech text-slate-400 uppercase mr-1">Color:</span>
        {PRESET_COLORS.slice(0, 5).map((col) => (
          <button
            key={col}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              applyTextColour(col);
            }}
            style={{ backgroundColor: col }}
            className="w-4 h-4 rounded-full border border-white/30 cursor-pointer hover:scale-110 transition-transform"
          />
        ))}
        <input
          type="color"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => applyTextColour(e.target.value)}
          className="w-4 h-4 rounded cursor-pointer border-none bg-transparent"
          title="Custom HEX Color"
        />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleEyedropperForText();
          }}
          className="p-1 hover:bg-white/10 rounded text-cyan-400 hover:text-cyan-300 cursor-pointer"
          title="Eyedropper Tool"
        >
          <Pipette className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const SHORTCUTS = [
    ["Select an item", "Click it"],
    ["Select a part of a group", "Double-click it"],
    ["Type in a text item", "Double-click it, or Enter"],
    ["Insert / edit a link", "Ctrl+K (while editing text)"],
    ["Select several", "Ctrl+click, or drag a box on empty canvas"],
    ["Select everything", "Ctrl+A"],
    ["Group / ungroup", "Ctrl+G / Ctrl+Shift+G"],
    ["One layer forward / back", "Ctrl+] / Ctrl+["],
    ["To the front / back", "Ctrl+Shift+] / Ctrl+Shift+["],
    ["Move", "Drag, or arrow keys (Shift: 10px)"],
    ["Place freely (no snapping)", "Hold Alt while dragging"],
    ["Keep proportions", "Hold Shift while resizing"],
    ["Copy / cut / paste", "Ctrl+C / Ctrl+X / Ctrl+V"],
    ["Duplicate", "Ctrl+D"],
    ["Delete", "Delete or Backspace"],
    ["Undo / redo", "Ctrl+Z / Ctrl+Y"],
    ["Step back / exit full screen", "Esc"],
  ];

  const renderShortcuts = () => {
    if (!showShortcuts || rawHtmlMode) return null;
    return (
      <div
        data-floating-control="true"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute right-3 top-3 z-50 w-72 rounded-xl border border-white/20 bg-[#181A20]/95 p-3 text-white shadow-2xl backdrop-blur-md select-none"
      >
        <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-200">
            <Keyboard className="h-3.5 w-3.5 text-blue-400" />
            Canvas shortcuts
          </span>
          <button
            type="button"
            onClick={() => setShowShortcuts(false)}
            className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-1 vshield-canvas-scroll">
          {SHORTCUTS.map(([action, keys]) => (
            <div key={action} className="flex items-center justify-between gap-2 text-[9px]">
              <span className="text-slate-300">{action}</span>
              <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono-tech text-[8px] font-semibold text-slate-200">
                {keys}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderSelectionPane = () => {
    if (!showItemsPane || rawHtmlMode) return null;
    const page = pageEl();
    const top = layerItems(page).slice().reverse();
    const selected = selectedItems();
    const canGroup = selected.length >= 2 && selected.every((el) => el.parentElement === page && !isGroupEl(el));
    const canUngroup =
      selected.some(isGroupEl) || (selected.length === 1 && isGroupEl(selected[0].parentElement));
    const paneBtn =
      "flex items-center gap-1 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[8.5px] font-semibold text-slate-200 hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer";

    const renderRow = (el, depth) => {
      const isGroup = isGroupEl(el);
      const hidden = el.getAttribute("data-hidden") === "true";
      const isSelected = selected.includes(el);
      const isRenaming = renamingItem?.el === el;
      const collapsed = isGroup && collapsedGroupsRef.current.has(el);
      const dropHere = dropTargetEl?.el === el ? dropTargetEl.where : null;
      const parts = isGroup ? layerItems(el).slice().reverse() : [];

      return (
        <div key={itemKey(el)}>
          <div
            draggable={!isRenaming}
            onDragStart={(e) => {
              draggedItemRef.current = el;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", itemName(el));
            }}
            onDragOver={(e) => {
              const moved = draggedItemRef.current;
              if (!moved || moved === el || moved.contains(el)) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              const where = e.clientY - r.top < r.height / 2 ? "above" : "below";
              setDropTargetEl((prev) => (prev?.el === el && prev.where === where ? prev : { el, where }));
            }}
            onDragLeave={() => setDropTargetEl((prev) => (prev?.el === el ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              dropPaneItem(el, e.clientY - r.top < r.height / 2);
            }}
            onDragEnd={() => {
              draggedItemRef.current = null;
              setDropTargetEl(null);
            }}
            onClick={(e) => selectFromPane(el, e)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setRenamingItem({ el, name: itemName(el) });
            }}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex items-center gap-1.5 pr-1.5 py-1 rounded text-[9.5px] cursor-pointer select-none border-y ${
              dropHere === "above"
                ? "border-t-blue-400 border-b-transparent"
                : dropHere === "below"
                  ? "border-t-transparent border-b-blue-400"
                  : "border-transparent"
            } ${
              isSelected
                ? "bg-blue-600/35 text-white"
                : hidden
                  ? "text-slate-500 hover:bg-white/5"
                  : "text-slate-200 hover:bg-white/10"
            }`}
          >
            {isGroup ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (collapsed) collapsedGroupsRef.current.delete(el);
                  else collapsedGroupsRef.current.add(el);
                  setDragFrame((n) => n + 1);
                }}
                className="flex h-4 w-4 items-center justify-center rounded hover:bg-white/10 text-slate-400 cursor-pointer"
                title={collapsed ? "Expand group" : "Collapse group"}
              >
                <ChevronDown className={`h-3 w-3 transition-transform ${collapsed ? "-rotate-90" : ""}`} />
              </button>
            ) : (
              <span className="w-4 flex-shrink-0" />
            )}

            {isRenaming ? (
              <input
                type="text"
                autoFocus
                value={renamingItem.name}
                onChange={(e) => setRenamingItem({ el, name: e.target.value })}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") saveItemName();
                  if (e.key === "Escape") setRenamingItem(null);
                }}
                onBlur={saveItemName}
                className="min-w-0 flex-1 rounded border border-blue-400 bg-black/60 px-1 py-0 text-[9.5px] text-white outline-none"
              />
            ) : (
              <span className={`min-w-0 flex-1 truncate ${hidden ? "line-through" : ""}`} title={`${itemName(el)} — double-click to rename`}>
                {itemName(el)}
              </span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleHidden(el);
              }}
              className={`rounded p-0.5 cursor-pointer ${
                hidden ? "text-slate-500 hover:text-white" : "text-slate-400 opacity-60 group-hover:opacity-100 hover:text-white"
              }`}
              title={hidden ? "Show item" : "Hide item"}
            >
              {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            </button>
          </div>
          {isGroup && !collapsed && parts.map((p) => renderRow(p, depth + 1))}
        </div>
      );
    };

    return (
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="flex min-h-0 w-60 flex-shrink-0 flex-col overflow-hidden rounded-br-2xl border-l border-t border-white/15 bg-[#181A20] text-white select-none dark:border-black/10"
      >
        <div className="flex items-center justify-between border-b border-white/10 bg-[#1F2128] px-2.5 py-1.5">
          <span className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-wider">
            <Layers className="h-3.5 w-3.5 text-blue-400" />
            Selection
          </span>
          <button
            type="button"
            onClick={() => setShowItemsPane(false)}
            className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            title="Close Selection pane"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1 border-b border-white/10 px-2 py-1.5">
          <button type="button" className={paneBtn} onClick={() => setAllHidden(false)}>
            <Eye className="h-2.5 w-2.5" /> Show all
          </button>
          <button type="button" className={paneBtn} onClick={() => setAllHidden(true)}>
            <EyeOff className="h-2.5 w-2.5" /> Hide all
          </button>
          <span className="mx-0.5 h-3 w-px bg-white/15" />
          <button type="button" className={paneBtn} disabled={!selected.length} onClick={() => changeLayer("forward")} title="Bring forward">
            <ArrowUp className="h-2.5 w-2.5" />
          </button>
          <button type="button" className={paneBtn} disabled={!selected.length} onClick={() => changeLayer("backward")} title="Send backward">
            <ArrowDown className="h-2.5 w-2.5" />
          </button>
          <span className="mx-0.5 h-3 w-px bg-white/15" />
          <button type="button" className={paneBtn} disabled={!canGroup} onClick={groupSelection}>
            <Group className="h-2.5 w-2.5" /> Group
          </button>
          <button type="button" className={paneBtn} disabled={!canUngroup} onClick={() => ungroupSelection()}>
            <Ungroup className="h-2.5 w-2.5" /> Ungroup
          </button>
        </div>

        <div className="flex items-center justify-between px-2.5 pt-1.5 pb-0.5">
          <span className="text-[7.5px] font-bold uppercase tracking-wider text-slate-400">Layer order</span>
          <span className="text-[7.5px] text-slate-500">Front at top</span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto p-1.5 pt-0.5 vshield-canvas-scroll">
          {top.length === 0 ? (
            <p className="px-2 py-6 text-center text-[9.5px] text-slate-400">
              No items on certificate yet. Add text, shapes, links, or pictures.
            </p>
          ) : (
            top.map((el) => renderRow(el, 0))
          )}
        </div>
      </div>
    );
  };

  const renderGroupingOverlays = () => {
    const editor = editorRef.current;
    if (!editor) return null;
    const multi = pickedBlocks.filter((el) => el.isConnected && editor.contains(el));
    const frames = multi.map((el) => toOverlay(el.getBoundingClientRect())).filter(Boolean);
    const box = frames.length ? unionRects(frames) : null;
    const parentGroup = isGroupEl(activeElement?.element?.parentElement)
      ? toOverlay(activeElement.element.parentElement.getBoundingClientRect())
      : multi.length && isGroupEl(multi[0].parentElement)
        ? toOverlay(multi[0].parentElement.getBoundingClientRect())
        : null;
    const sc = scrollerRef.current;
    const multiBarAbove = box ? box.top - (sc?.scrollTop || 0) > 48 : false;
    const barTop = box ? (multiBarAbove ? box.top - 8 : box.top + box.height + 8) : 0;
    const allOnPage = multi.length >= 2 && multi.every((el) => el.parentElement === pageEl() && !isGroupEl(el));
    const tool = "rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer";

    return (
      <>
        {parentGroup && (
          <div
            data-floating-control="true"
            aria-hidden="true"
            style={{ position: "absolute", ...parentGroup, pointerEvents: "none", zIndex: 6 }}
            className="rounded-sm border border-dashed border-slate-400/80"
          />
        )}
        {frames.map((b, i) => (
          <div
            key={`picked-${i}`}
            data-floating-control="true"
            aria-hidden="true"
            style={{ position: "absolute", ...b, pointerEvents: "none", zIndex: 7 }}
            className="border-2 border-[#2563EB]"
          />
        ))}
        {box && (
          <>
            <div
              data-floating-control="true"
              aria-hidden="true"
              style={{ position: "absolute", left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8, pointerEvents: "none", zIndex: 7 }}
              className="border border-dashed border-[#2563EB]/70"
            />
            <div
              data-floating-control="true"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "absolute",
                left: Math.max(0, box.left - 4),
                top: Math.max(0, barTop),
                transform: multiBarAbove ? "translateY(-100%)" : "none",
                maxWidth: Math.max(240, (sc?.clientWidth || 600) - Math.max(0, box.left - 4) - 8),
                zIndex: 41,
              }}
              className="flex flex-wrap items-center gap-0.5 rounded-lg border border-white/20 bg-[#1A1C23] p-1 text-white shadow-2xl select-none"
            >
              <span className="px-1 text-[8.5px] font-bold text-slate-300">{multi.length} selected</span>
              <span className="mx-0.5 h-3.5 w-px bg-white/15" />
              <button type="button" onClick={() => alignSelection("left")} className={tool} title="Align left">
                <AlignStartVertical className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => alignSelection("center")} className={tool} title="Center horizontally">
                <AlignHorizontalJustifyCenter className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => alignSelection("right")} className={tool} title="Align right">
                <AlignEndVertical className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => alignSelection("top")} className={tool} title="Align top">
                <AlignStartHorizontal className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => alignSelection("middle")} className={tool} title="Center vertically">
                <AlignVerticalJustifyCenter className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => alignSelection("bottom")} className={tool} title="Align bottom">
                <AlignEndHorizontal className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => distributeSelection("horizontal")} disabled={multi.length < 3} className={`${tool} disabled:opacity-30`} title="Distribute horizontally">
                <AlignHorizontalSpaceAround className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => distributeSelection("vertical")} disabled={multi.length < 3} className={`${tool} disabled:opacity-30`} title="Distribute vertically">
                <AlignVerticalSpaceAround className="h-3.5 w-3.5" />
              </button>
              <span className="mx-0.5 h-3.5 w-px bg-white/15" />
              <button type="button" onClick={() => changeLayer("forward")} className={tool} title="Bring forward">
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => changeLayer("backward")} className={tool} title="Send backward">
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              {allOnPage && (
                <button type="button" onClick={groupSelection} className="ml-0.5 flex items-center gap-1 rounded bg-[#2563EB] px-1.5 py-0.5 text-[9px] font-bold text-white hover:bg-blue-700 cursor-pointer" title="Group (Ctrl+G)">
                  <Group className="h-3 w-3" />
                  Group
                </button>
              )}
              <button type="button" onClick={duplicateActiveItem} className={tool} title="Duplicate (Ctrl+D)">
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={deleteActiveItem} className="rounded p-1 text-red-400 hover:bg-red-500/20 hover:text-red-300 cursor-pointer" title="Delete">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
        {selectBox && (
          <div
            data-floating-control="true"
            aria-hidden="true"
            style={{ position: "absolute", ...selectBox, pointerEvents: "none", zIndex: 42 }}
            className="rounded-sm border border-[#2563EB] bg-[#2563EB]/10"
          />
        )}
      </>
    );
  };

  const renderFloatingObjectControls = () => {
    const el = activeElement?.element;
    if (!el || !el.isConnected || el.style.display === "none") return null;
    const sc = scrollerRef.current;
    const frame = toOverlay(el.getBoundingClientRect());
    if (!sc || !frame) return null;
    const isGroup = isGroupEl(el);
    const editing = editingItem === el;
    const r = pageRectOf(el);
    const picture = activePicture();
    const visibleTop = frame.top - sc.scrollTop;
    const roomBelow = sc.clientHeight - (visibleTop + frame.height);
    const barAbove = roomBelow < 90 && visibleTop > 90;
    const openMenuUpward = barAbove ? visibleTop > 200 : roomBelow < 200 && visibleTop > 200;
    const barMaxWidth = Math.max(240, Math.min(700, sc.clientWidth - 12));
    const barLeft = Math.max(4, Math.min(frame.left, sc.clientWidth - barMaxWidth - 4));
    const tool = "p-1 hover:bg-white/10 rounded text-slate-300 hover:text-white cursor-pointer";
    const chip = "flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white text-[9px] font-bold cursor-pointer";
    const menuStyle = {
      bottom: openMenuUpward ? "100%" : "auto",
      top: openMenuUpward ? "auto" : "100%",
      marginBottom: openMenuUpward ? "4px" : "0px",
      marginTop: openMenuUpward ? "0px" : "4px",
    };

    const lengthInput = (value, onCommit, label, width = "w-11") => (
      <input
        key={`${label}-${value}-${lengthUnit}`}
        type="number"
        step={lengthUnit === "cm" ? "0.05" : "1"}
        defaultValue={value}
        aria-label={label}
        title={`${label} (${lengthUnit}). Enter to apply.`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.currentTarget.value = value;
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          if (e.target.value !== String(value)) onCommit(e.target.value);
        }}
        className={`${width} px-1 py-0 bg-black/60 rounded border border-white/20 text-[8.5px] text-white outline-none`}
      />
    );

    const handles = [
      ["top-left", "-top-1.5 -left-1.5 cursor-nwse-resize"],
      ["top-right", "-top-1.5 -right-1.5 cursor-nesw-resize"],
      ["bottom-left", "-bottom-1.5 -left-1.5 cursor-nesw-resize"],
      ["bottom-right", "-bottom-1.5 -right-1.5 cursor-nwse-resize"],
      ...(frame.height >= 28
        ? [
            ["left", "top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize"],
            ["right", "top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize"],
          ]
        : []),
      ...(frame.width >= 48
        ? [
            ["top", "-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize"],
            ["bottom", "-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize"],
          ]
        : []),
    ];

    return (
      <>
        <div
          data-floating-control="true"
          style={{
            position: "absolute",
            ...frame,
            pointerEvents: "none",
            border: editing ? "2px solid #16A34A" : `2px ${isGroup ? "dashed" : "solid"} #2563EB`,
            zIndex: 40,
          }}
        >
          {editing && (
            <span className="absolute -top-5 left-0 rounded bg-[#16A34A] px-1.5 py-0.5 text-[8px] font-bold text-white shadow">
              Typing: Esc to finish
            </span>
          )}
          {!editing &&
            handles.map(([handle, place]) => (
              <div
                key={handle}
                onMouseDown={(e) => startResizeItem(e, handle)}
                onClick={(e) => e.stopPropagation()}
                className={`absolute h-3 w-3 rounded-sm border-2 border-[#2563EB] bg-white pointer-events-auto ${place}`}
                title="Resize (Shift keeps proportions)"
              />
            ))}
        </div>

        <div
          data-floating-control="true"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "absolute",
            left: barLeft,
            top: barAbove ? frame.top - 8 : frame.top + frame.height + 8,
            transform: barAbove ? "translateY(-100%)" : "none",
            maxWidth: barMaxWidth,
            width: "max-content",
            zIndex: 41,
          }}
          className="flex flex-wrap items-center gap-1 rounded-lg border border-white/20 bg-[#1A1C23] p-1 text-white shadow-2xl select-none"
        >
          <div className="flex items-center gap-1 pr-1 border-r border-white/15 font-mono-tech text-[8.5px]">
            <span className="text-slate-400">X</span>
            {lengthInput(toUnit(r.left, lengthUnit), (v) => setItemBox("x", v), "X position")}
            <span className="text-slate-400">Y</span>
            {lengthInput(toUnit(r.top, lengthUnit), (v) => setItemBox("y", v), "Y position")}
            <span className="text-slate-400">W</span>
            {lengthInput(toUnit(r.width, lengthUnit), (v) => setItemBox("w", v), "Width")}
            <span className="text-slate-400">H</span>
            {lengthInput(toUnit(r.height, lengthUnit), (v) => setItemBox("h", v), "Height")}
            <button
              type="button"
              onClick={() => changeLengthUnit(lengthUnit === "px" ? "cm" : "px")}
              className="rounded border border-white/20 px-1 text-[8px] font-bold uppercase text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              {lengthUnit}
            </button>
            <span className="text-emerald-400 font-bold">({aspectRatioText})</span>
          </div>

          {!isGroup && (
            <div className="flex items-center gap-1 pr-1 border-r border-white/15">
              {PRESET_COLORS.slice(0, 3).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => updateActiveItemColor(color)}
                  style={{ backgroundColor: color }}
                  className="w-4 h-4 rounded-full border border-white/30 cursor-pointer hover:scale-110"
                  title={`Fill ${color}`}
                />
              ))}
              <input
                type="color"
                onChange={(e) => updateActiveItemColor(e.target.value)}
                className="w-4 h-4 rounded cursor-pointer border-none bg-transparent"
                title="Custom fill colour"
              />
              <button
                type="button"
                onClick={() => updateActiveItemColor("transparent")}
                className="px-1.5 h-4 rounded border border-white/25 text-[8px] font-bold text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Transparent fill (no background)"
              >
                None
              </button>
              <button type="button" onClick={handleEyedropperForObject} className={tool} title="Eyedropper fill">
                <Pipette className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!isGroup && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowBorderMenu((p) => !p);
                  setShowShadowMenu(false);
                  setShowRoundedMenu(false);
                  setShowLayoutMenu(false);
                }}
                className={chip}
              >
                <Square className="w-3 h-3 text-cyan-400" />
                <span>Border</span>
              </button>
              {showBorderMenu && (
                <div style={menuStyle} className="absolute left-0 w-40 flex flex-col gap-1 rounded-lg border border-white/20 bg-[#1A1C23] p-2 text-left shadow-2xl z-50">
                  <span className="text-[7.5px] font-mono-tech uppercase text-slate-400">Width</span>
                  <div className="flex gap-1">
                    {BORDER_WIDTHS.map((w) => (
                      <button key={w} type="button" onClick={() => updateActiveItemBorder(undefined, w, undefined)} className="px-1.5 py-0.5 text-[8px] bg-white/10 rounded hover:bg-white/20 text-white cursor-pointer">
                        {w}
                      </button>
                    ))}
                  </div>
                  <span className="text-[7.5px] font-mono-tech uppercase text-slate-400 mt-1">Style</span>
                  <div className="flex gap-1">
                    {BORDER_STYLES.map((st) => (
                      <button key={st} type="button" onClick={() => updateActiveItemBorder(st, undefined, undefined)} className="px-1.5 py-0.5 text-[8px] bg-white/10 rounded hover:bg-white/20 text-white cursor-pointer">
                        {st}
                      </button>
                    ))}
                  </div>
                  <span className="text-[7.5px] font-mono-tech uppercase text-slate-400 mt-1">Colour</span>
                  <div className="flex items-center gap-1">
                    {PRESET_COLORS.slice(0, 6).map((c) => (
                      <button key={c} type="button" onClick={() => updateActiveItemBorder(undefined, undefined, c)} style={{ backgroundColor: c }} className="h-3.5 w-3.5 rounded-full border border-white/30 hover:scale-110 cursor-pointer" />
                    ))}
                    <input type="color" onChange={(e) => updateActiveItemBorder(undefined, undefined, e.target.value)} className="h-4 w-4 cursor-pointer rounded border-none bg-transparent" />
                  </div>
                </div>
              )}
            </div>
          )}

          {!isGroup && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowShadowMenu((p) => !p);
                  setShowRoundedMenu(false);
                  setShowBorderMenu(false);
                  setShowLayoutMenu(false);
                }}
                className={chip}
              >
                <Layers className="w-3 h-3 text-amber-400" />
                <span>Shadow</span>
              </button>
              {showShadowMenu && (
                <div style={menuStyle} className="absolute left-0 w-28 flex flex-col gap-0.5 rounded-lg border border-white/20 bg-[#1A1C23] p-1 text-left shadow-2xl z-50">
                  {SHADOW_PRESETS.map((s) => (
                    <button key={s.label} type="button" onClick={() => updateActiveItemShadow(s.value)} className="w-full text-left px-2 py-1 text-[9px] font-semibold text-slate-200 hover:bg-white/10 rounded cursor-pointer">
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!isGroup && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowRoundedMenu((prev) => {
                    if (!prev) {
                      const max = Math.max(...CORNERS.map(cornerRadiusOf), 0);
                      if (max > 0) setCornerAmount(Math.min(50, max));
                    }
                    return !prev;
                  });
                  setShowShadowMenu(false);
                  setShowBorderMenu(false);
                  setShowLayoutMenu(false);
                }}
                className={chip}
              >
                <Square className="w-3 h-3 text-emerald-400" />
                <span>Corners</span>
              </button>
              {showRoundedMenu && (
                <div style={menuStyle} className="absolute left-0 w-52 flex flex-col gap-2 rounded-lg border border-white/20 bg-[#1A1C23] p-2.5 text-left shadow-2xl z-50">
                  <div className="flex items-center justify-between text-[8px] font-mono-tech text-slate-400 uppercase">
                    <span>Corner radius</span>
                    <span className="text-white font-bold">{cornerAmount}px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="50"
                    value={cornerAmount}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10) || 0;
                      setCornerAmount(v);
                      setAllCorners(v);
                    }}
                    className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[#2563EB]"
                  />
                  <div className="border-t border-white/10 pt-1.5">
                    <span className="text-[7.5px] font-mono-tech font-bold uppercase text-slate-400">Round each corner</span>
                    <div className="mx-auto mt-1 grid w-[72px] grid-cols-2 gap-1">
                      {[["tl", "↖"], ["tr", "↗"], ["bl", "↙"], ["br", "↘"]].map(([corner, arrow]) => {
                        const on = cornerRadiusOf(corner) > 0;
                        return (
                          <button
                            key={corner}
                            type="button"
                            onClick={() => toggleCorner(corner)}
                            className={`flex h-7 items-center justify-center rounded text-[11px] font-bold cursor-pointer ${
                              on ? "bg-[#2563EB] text-white" : "bg-white/10 text-slate-300 hover:bg-white/20"
                            }`}
                          >
                            {arrow}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="border-t border-white/10 pt-1.5">
                    <span className="text-[7.5px] font-mono-tech font-bold uppercase text-slate-400">Round one side only</span>
                    <div className="mt-1 grid grid-cols-4 gap-1">
                      {["top", "right", "bottom", "left"].map((side) => (
                        <button key={side} type="button" onClick={() => roundOnlySide(side)} className="rounded bg-white/10 px-1 py-1 text-[8px] font-bold capitalize text-slate-200 hover:bg-white/20 cursor-pointer">
                          {side}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1 border-t border-white/10 pt-1.5">
                    <button type="button" onClick={() => setAllCorners(cornerAmount || 12)} className="rounded px-1 py-0.5 text-[8.5px] font-semibold text-slate-200 hover:bg-white/10 cursor-pointer">
                      All
                    </button>
                    <button type="button" onClick={() => setAllCorners(0)} className="rounded px-1 py-0.5 text-[8.5px] font-semibold text-slate-200 hover:bg-white/10 cursor-pointer">
                      None
                    </button>
                    <button type="button" onClick={() => updateActiveItemRoundedness("9999px", false)} className="rounded px-1 py-0.5 text-[8.5px] font-semibold text-slate-200 hover:bg-white/10 cursor-pointer">
                      Pill
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {!isGroup && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowLayoutMenu((p) => !p);
                  setShowShadowMenu(false);
                  setShowRoundedMenu(false);
                  setShowBorderMenu(false);
                }}
                className={chip}
              >
                <SlidersHorizontal className="w-3 h-3 text-violet-300" />
                <span>Padding</span>
              </button>
              {showLayoutMenu && (
                <div style={menuStyle} className="absolute left-0 w-40 flex flex-col gap-1.5 rounded-lg border border-white/20 bg-[#1A1C23] p-2 text-left shadow-2xl z-50">
                  <label className="flex items-center justify-between gap-2 text-[8.5px] text-slate-200">
                    <span>Padding ({lengthUnit})</span>
                    {lengthInput(toUnit(readItemPadding(el), lengthUnit), setItemPadding, "Padding", "w-14")}
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-0.5 pl-1 border-l border-white/15">
            <button type="button" onClick={() => alignSelection("left")} className={tool} title="Align left">
              <AlignStartVertical className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => alignSelection("center")} className={tool} title="Center horizontally">
              <AlignHorizontalJustifyCenter className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => alignSelection("right")} className={tool} title="Align right">
              <AlignEndVertical className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => alignSelection("top")} className={tool} title="Align top">
              <AlignStartHorizontal className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => alignSelection("middle")} className={tool} title="Center vertically">
              <AlignVerticalJustifyCenter className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => alignSelection("bottom")} className={tool} title="Align bottom">
              <AlignEndHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 pl-1 border-l border-white/15">
            <button type="button" onClick={() => changeLayer("forward")} className={tool} title="Bring forward">
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => changeLayer("backward")} className={tool} title="Send backward">
              <ArrowDown className="w-3.5 w-3.5" />
            </button>
            <button type="button" onClick={() => changeLayer("front")} className={tool} title="Bring to front">
              <BringToFront className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => changeLayer("back")} className={tool} title="Send to back">
              <SendToBack className="w-3.5 h-3.5" />
            </button>
          </div>

          {picture && (
            <div className="flex items-center gap-1 pl-1 border-l border-white/15">
              <button
                type="button"
                onClick={() => startPictureReplace(picture.getAttribute("src") || "")}
                className={chip}
                title="Replace picture"
              >
                <ImageUp className="w-3 h-3 text-blue-300" />
                <span>Replace</span>
              </button>
              <input
                key={`alt-${itemKey(picture)}-${picture.getAttribute("alt") || ""}`}
                type="text"
                defaultValue={picture.getAttribute("alt") || ""}
                placeholder="Alt text"
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  if (e.target.value !== (picture.getAttribute("alt") || "")) setPictureAlt(e.target.value.trim());
                }}
                className="w-20 rounded border border-white/20 bg-black/60 px-1 py-0.5 text-[8.5px] text-white outline-none placeholder:text-slate-500"
              />
            </div>
          )}

          <div className="flex items-center gap-0.5 pl-1 border-l border-white/15">
            {isGroup && (
              <button type="button" onClick={() => ungroupSelection(el)} className={chip} title="Ungroup">
                <Ungroup className="w-3 h-3 text-cyan-400" />
                <span>Ungroup</span>
              </button>
            )}
            {!isGroup && hasText(el) && !editing && (
              <button type="button" onClick={() => startEditing(el, { selectAll: false })} className={chip} title="Edit text">
                <Type className="w-3 h-3 text-slate-300" />
                <span>Edit text</span>
              </button>
            )}
            <button type="button" onClick={duplicateActiveItem} className={tool} title="Duplicate (Ctrl+D)">
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={deleteActiveItem} className="p-1 hover:bg-red-500/20 rounded text-red-400 hover:text-red-300 cursor-pointer" title="Delete">
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      </>
    );
  };

  const renderPreviewModal = () => {
    if (!previewDoc || typeof document === "undefined") return null;

    return createPortal(
      <div
        className="fixed inset-0 z-[2147483647] flex flex-col bg-black/85 backdrop-blur-sm p-4 sm:p-8"
        onClick={() => setPreviewDoc(null)}
      >
        <div
          className="mx-auto flex w-full max-w-5xl flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#12141A] shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex h-12 flex-shrink-0 items-stretch justify-between border-b border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#12141A]">
            <div className="px-5 flex items-center gap-2">
              <Award className="h-4 w-4 text-[#16A34A]" />
              <span className="font-voda text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Certificate Preview (Sample Data)
              </span>
            </div>
            <div className="flex items-center h-full flex-shrink-0">
              <div className="px-3 flex items-center">
                <button
                  type="button"
                  onClick={() =>
                    exportCertificateAsPdf(previewDoc, {
                      fileName: "Certificate_Preview",
                    })
                  }
                  className="h-7 px-3.5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-[9px] font-bold font-voda uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
                  title="Download Certificate as PDF"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download as PDF</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="px-4 h-full flex items-center justify-center border-l border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:bg-red-500/10 hover:text-red-500 transition-colors cursor-pointer"
                title="Close preview (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <ScaledCertificateFrame
            html={previewDoc}
            title="Certificate Live Preview"
            className="bg-slate-100 dark:bg-slate-950"
          />
        </div>
      </div>,
      document.body,
    );
  };

  const renderEditorWorkspace = (expanded = false) => {
    const inlineHeight = Math.max(260, Math.round(CERT_OUTER_HEIGHT * canvasFit + CANVAS_GUTTER_PX * 2));
    return (
      <div
        style={{ borderWidth: "4px" }}
        className={`w-full rounded-2xl border border-[#202127] dark:border-white/10 bg-[#202127] dark:bg-white shadow-xs flex flex-col relative z-20 overflow-visible ${
          expanded ? "flex-1 min-h-0" : ""
        }`}
      >
        {renderToolbar()}

        {pictureIssues.missing.length > 0 && (
          <div className="flex flex-shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1 text-[10px] text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-200">
            <ImageIcon className="h-3 w-3 flex-shrink-0" />
            <span className="min-w-0 truncate">
              <strong>{picturesLabel(pictureIssues.missing.length)}</strong> cannot be displayed.{" "}
              {rawHtmlMode ? "Use the Upload button above its highlighted code." : "Upload each one where marked."}
            </span>
          </div>
        )}

        <div
          className={`flex min-h-0 w-full overflow-hidden ${expanded ? "flex-1" : "flex-none"}`}
          style={!expanded ? { height: `${inlineHeight}px` } : undefined}
        >
          <div
            ref={workspaceRef}
            className={`relative min-h-0 min-w-0 w-full h-full flex-1 border-t border-slate-200 dark:border-white/10 overflow-hidden bg-[#E9EBEF] dark:bg-[#202127] ${
              showItemsPane && !rawHtmlMode ? "rounded-bl-2xl" : "rounded-b-2xl"
            }`}
          >
            {renderFloatingTextSelectionColorBar()}
            {renderShortcuts()}

            {rawHtmlMode ? (
              <div className="absolute inset-0 overflow-y-auto vshield-canvas-scroll z-0 bg-white">
                <HtmlCodeEditor
                  value={rawHtmlCode}
                  disabled={disabled}
                  onChange={handleRawHtmlCode}
                  ariaLabel="Certificate HTML"
                  pictureFix={{
                    isMissing: isMissingPicture,
                    onUpload: startPictureReplace,
                    busySrc: pictureBusy,
                  }}
                  placeholder="Write certificate HTML here..."
                />
              </div>
            ) : (
              <div
                ref={scrollerRef}
                tabIndex={-1}
                onMouseDown={handleWorkspaceMouseDown}
                onClick={handleCanvasClick}
                onDoubleClick={handleCanvasDoubleClick}
                onPaste={handlePaste}
                onScroll={() => setDragFrame((n) => n + 1)}
                className="vshield-canvas-scroll absolute inset-0 z-0 overflow-hidden outline-none flex flex-col items-center justify-center"
              >
                <div
                  style={{
                    width: `${CERT_OUTER_WIDTH * canvasFit}px`,
                    height: `${CERT_OUTER_HEIGHT * canvasFit}px`,
                    margin: expanded ? "auto" : `${CANVAS_GUTTER_PX}px auto`,
                    position: "relative",
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      width: `${CERT_OUTER_WIDTH}px`,
                      height: `${CERT_OUTER_HEIGHT}px`,
                      transform: `scale(${canvasFit})`,
                      transformOrigin: "0 0",
                      boxSizing: "border-box",
                      backgroundColor: bgColor,
                      ...(bgImage
                        ? {
                            backgroundImage: `url('${bgImage}')`,
                            backgroundSize: "cover",
                            backgroundPosition: "center",
                          }
                        : {}),
                      overflow: "hidden",
                    }}
                    className="shadow-xl"
                  >
                    <div
                      ref={editorRef}
                      role="application"
                      aria-label="Certificate canvas"
                      onInput={() => {
                        typingRef.current = true;
                        synchroniseEditorValue();
                      }}
                      onKeyUp={saveSelection}
                      onMouseUp={saveSelection}
                      onBlur={saveSelection}
                      style={{
                        ...CERTIFICATE_TEXT_STYLE,
                        width: `${CERT_INNER_WIDTH}px`,
                        height: `${CERT_INNER_HEIGHT}px`,
                        color: "#1E293B",
                        backgroundColor: "transparent",
                        ...(showGridlines
                          ? {
                              backgroundImage:
                                "linear-gradient(to right, rgba(37,99,235,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,0.08) 1px, transparent 1px)",
                              backgroundSize: "20px 20px",
                            }
                          : {}),
                      }}
                      className={`
                        vshield-editor-canvas relative outline-none
                        [&_a]:text-blue-600 [&_a]:underline
                        [&_blockquote]:mx-10 [&_blockquote]:my-[1em]
                        [&_h1]:my-[0.4em] [&_h1]:font-bold
                        [&_h2]:my-[0.5em] [&_h2]:font-bold
                        [&_h3]:my-[0.6em] [&_h3]:font-bold
                        [&_p]:my-[0.35em]
                        [&_ul]:my-[0.5em] [&_ul]:list-disc [&_ul]:pl-8
                        [&_ol]:my-[0.5em] [&_ol]:list-decimal [&_ol]:pl-8
                        [&_img]:inline [&_img]:align-baseline
                        ${disabled ? "cursor-not-allowed opacity-70" : ""}
                      `}
                    />

                    {snapGuide?.x != null && (
                      <div
                        aria-hidden="true"
                        style={{ position: "absolute", left: snapGuide.x, top: 0, height: CERT_INNER_HEIGHT, pointerEvents: "none", zIndex: 9999 }}
                        className="w-0 border-l border-dashed border-fuchsia-500"
                      />
                    )}
                    {snapGuide?.y != null && (
                      <div
                        aria-hidden="true"
                        style={{ position: "absolute", top: snapGuide.y, left: 0, width: CERT_INNER_WIDTH, pointerEvents: "none", zIndex: 9999 }}
                        className="h-0 border-t border-dashed border-fuchsia-500"
                      />
                    )}
                  </div>
                </div>

                {pictureIssues.marks.map((m) => (
                  <div
                    key={m.key}
                    data-floating-control="true"
                    style={{
                      position: "absolute",
                      left: m.left,
                      top: m.top,
                      width: m.width,
                      height: m.height,
                      zIndex: 6,
                      pointerEvents: "none",
                    }}
                    className="flex flex-col items-center justify-center gap-1 rounded-md border-[1.5px] border-dashed border-slate-400/80 bg-slate-100/40"
                  >
                    <button
                      type="button"
                      disabled={pictureBusy === m.src}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => startPictureReplace(m.src)}
                      style={{ pointerEvents: "auto" }}
                      className="flex items-center gap-1 rounded-md border border-slate-300 bg-slate-200 px-2 py-1 text-[9.5px] font-bold text-slate-700 shadow-sm hover:bg-slate-100 cursor-pointer"
                    >
                      <Upload className="h-3 w-3" />
                      {pictureBusy === m.src ? "Uploading..." : "Upload picture"}
                    </button>
                  </div>
                ))}

                {renderGroupingOverlays()}
                {renderFloatingObjectControls()}
              </div>
            )}
          </div>
          {renderSelectionPane()}
        </div>
      </div>
    );
  };

  return (
    <>
      <style>{`
        .vshield-editor-canvas img:not([src^="https:"]):not([src^="data:"]) {
          display: inline-block;
          min-width: 140px;
          min-height: 64px;
        }
        .vshield-editor-canvas .vshield-canvas-item { cursor: default; }
        .vshield-editor-canvas .vshield-page > .vshield-canvas-item:hover,
        .vshield-editor-canvas .vshield-group-item > .vshield-canvas-item:hover {
          outline: 1px dashed rgba(37, 99, 235, 0.55);
          outline-offset: 0px;
        }
        .vshield-editor-canvas [contenteditable="true"] { cursor: text; outline: none !important; }
        .vshield-editor-canvas .vshield-fx {
          background-color: rgba(153, 0, 153, 0.12);
          color: #990099;
          font-weight: bold;
          padding: 1px 5px;
          border-radius: 4px;
          font-family: monospace;
        }
        .vshield-editor-canvas a { cursor: default; }
        .vshield-canvas-scroll {
          scrollbar-width: thin;
          scrollbar-color: #cbd5e1 transparent;
        }
        .dark .vshield-canvas-scroll {
          scrollbar-color: #475569 transparent;
        }
        .vshield-canvas-scroll::-webkit-scrollbar { width: 5px; height: 5px; }
        .vshield-canvas-scroll::-webkit-scrollbar-track { background: transparent; }
        .vshield-canvas-scroll::-webkit-scrollbar-thumb { background-color: #cbd5e1; border-radius: 9999px; }
        .dark .vshield-canvas-scroll::-webkit-scrollbar-thumb { background-color: #475569; }
      `}</style>

      {!isExpanded && <div className="w-full min-w-0">{renderEditorWorkspace(false)}</div>}

      {isExpanded &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[2147483647] bg-white dark:bg-black backdrop-blur-sm p-4 flex flex-col justify-between">
            <div className="w-full flex-1 flex flex-col min-h-0 overflow-hidden">
              {renderEditorWorkspace(true)}
            </div>
            <div className="flex justify-end items-center gap-2.5 pt-3 flex-shrink-0">
              <button
                type="button"
                onClick={handleToggleExpand}
                className="w-[100px] h-[26px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center tracking-wider"
              >
                Done Editing
              </button>
              {onSave && (
                <button
                  type="button"
                  onClick={onSave}
                  disabled={saveDisabled}
                  className="min-w-[90px] px-5 h-[26px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed"
                >
                  {saveLabel}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}

      {renderPreviewModal()}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          title={toast.title}
          duration={2500}
          onClose={() => setToast(null)}
        />
      )}
    </>
  );
};

export default CertificateCanvasEditor;
