"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  Image as ImageIcon,
  Sparkles,
  Download,
  ArrowRight,
  Loader2,
  Wand2,
  Copy,
  Check,
  Sliders,
  Camera,
  Sun,
  Layers,
  Sparkle,
  Dices,
  Eye,
  Aperture,
  Film,
  Gauge,
  Maximize2,
  Upload,
  Grid,
  RefreshCw,
  FolderArchive,
  X,
  Plus,
  Minus,
  Play,
  AlertCircle,
  Key,
  ChevronUp,
  Search,
  BookOpen,
  ZoomIn,
  CheckCircle2,
  Share2,
  ChevronDown,
  Type,
  Palette,
  Crop,
  SlidersHorizontal,
  Trash2,
  ImagePlus,
  Bookmark,
  ShieldCheck,
  ShieldAlert,
  Info,
  Gem,
  AtSign,
  Settings,
} from "lucide-react";
import { api, getMediaUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { loadStudioDraft, saveStudioDraftDebounced } from "@/lib/draftStorage";
import {
  startActiveJob,
  updateActiveJob,
  completeActiveJob,
  getLastCompletedJob,
  dismissCompletedJob,
} from "@/lib/generationTracker";
import dynamic from "next/dynamic";
import type { GenerationConfirmDetails } from "@/components/ui/GenerationConfirmModal";
import LiveProgressBar, { LogEntry } from "@/components/ui/LiveProgressBar";
import BeforeAfterSlider from "@/components/ui/BeforeAfterSlider";
import MentionReferencePopover, { MentionCandidate } from "@/components/studio/MentionReferencePopover";
import LazyImage from "@/components/ui/LazyImage";
import { getActiveCharacter, CharacterData, setActiveCharacter } from "@/lib/characters";

const GenerationConfirmModal = dynamic(() => import("@/components/ui/GenerationConfirmModal"), { ssr: false });
const HowItWorksModal = dynamic(() => import("@/components/ui/HowItWorksModal"), { ssr: false });
const BrandKitModal = dynamic(() => import("@/components/brand/BrandKitModal"), { ssr: false });
const SocialRepurposerModal = dynamic(() => import("@/components/social/SocialRepurposerModal"), { ssr: false });
const JewellerySuiteModal = dynamic(() => import("@/components/studio/JewellerySuiteModal"), { ssr: false });
const PromptVaultModal = dynamic(() => import("@/components/prompt/PromptVaultModal"), { ssr: false });

interface ModelOption {
  value: string;
  label: string;
  description: string;
  badge: string;
  category?: string;
  iconType?: "openai" | "google" | "flux" | "midjourney" | "bytedance" | "custom";
  active?: boolean;
}

const DIFFUSION_MODELS: ModelOption[] = [
  { value: "imagen_3", label: "Google Imagen 3", description: "Google flagship hyper-realistic lighting & micro-textures", badge: "PRO", category: "Featured models", iconType: "google" },
  { value: "gemini_flash_image", label: "Google Gemini 2.5 Flash", description: "Ultra-fast high fidelity image diffusion", badge: "FAST", category: "Google AI", iconType: "google" },
  { value: "gpt-image-2", label: "GPT Image 2", description: "4K Images with near-perfect text rendering & skin textures", badge: "PREMIUM", category: "Featured models", iconType: "openai" },
  { value: "gpt-image-1", label: "GPT Image 1 Pro", description: "Cinema-grade visual creation & dynamic range", badge: "PRO", category: "Featured models", iconType: "openai" },
  { value: "gpt-image-1-mini", label: "GPT Image 1 Mini", description: "Stunning everyday images, ultra-fast generation", badge: "FAST", category: "Featured models", iconType: "openai" },
  { value: "dall-e-3", label: "OpenAI DALL-E 3 HD", description: "High composition precision & strict prompt adherence", badge: "HD", category: "OpenAI", iconType: "openai" },
  { value: "flux_pro", label: "Flux.1 Pro (BFL)", description: "Next generation ultra-realistic studio typography & lighting", badge: "SOTA", category: "Black Forest Labs", iconType: "flux" },
  { value: "flux-schnell", label: "Flux.1 Schnell", description: "Speed latent diffusion and rapid concept ideation", badge: "FAST", category: "Black Forest Labs", iconType: "flux" },
  { value: "midjourney_v6", label: "Midjourney v6.1", description: "Artistic contrast, cinematic mood & editorial aesthetics", badge: "PRO", category: "Midjourney", iconType: "midjourney" },
  { value: "seedream_pro", label: "Seedream 5.0 Pro", description: "Logically consistent images with intelligent visual reasoning", badge: "PREMIUM", category: "ByteDance", iconType: "bytedance" },
  { value: "recraft_v3", label: "Recraft V3", description: "Top-tier vector graphics, branding & graphic design", badge: "NEW", category: "Graphic Studio", iconType: "custom" },
  { value: "sd_35_large", label: "Stable Diffusion 3.5 Large", description: "Open frontier multimodal prompt adherence", badge: "OPEN", category: "Stability AI", iconType: "custom" },
];

const MODEL_PRICES: Record<string, number> = {
  "gpt-image-2": 0.040,
  "gpt-image-1": 0.035,
  "gpt-image-1-mini": 0.020,
  "dall-e-3": 0.040,
  "imagen_3": 0.030,
  "gemini_flash_image": 0.025,
  "flux_pro": 0.050,
  "flux-schnell": 0.010,
  "midjourney_v6": 0.045,
  "seedream_pro": 0.035,
  "recraft_v3": 0.025,
  "sd_35_large": 0.030,
};

const RATIOS = [
  { id: "16:9", label: "16:9", sub: "Cinema / YouTube" },
  { id: "9:16", label: "9:16", sub: "Reels / TikTok" },
  { id: "1:1", label: "1:1", sub: "Square Social" },
  { id: "4:3", label: "4:3", sub: "Classic Photography" },
  { id: "21:9", label: "21:9", sub: "Cinemascope Ultrawide" },
];

const QUALITIES = [
  { id: "standard", label: "Standard", sub: "Fast Draft" },
  { id: "hd", label: "High", sub: "Studio Clarity" },
  { id: "ultra", label: "Master 8K", sub: "RAW Details & Micro-Textures" },
];

const RESOLUTIONS = [
  { id: "720p", label: "720p", sub: "1280x720 Draft" },
  { id: "1080p", label: "1080p", sub: "1920x1080 FHD" },
  { id: "2k", label: "2K", sub: "2560x1440 QHD" },
  { id: "4k", label: "4K", sub: "3840x2160 UHD" },
];

const LENSES = [
  { id: "Auto", label: "Auto Optics", sub: "AI Director Framing" },
  { id: "35mm Prime", label: "35mm Prime", sub: "Natural Street & Environmental" },
  { id: "85mm Portrait", label: "85mm Portrait", sub: "Glamour Shallow DOF" },
  { id: "24mm Anamorphic", label: "24mm Anamorphic", sub: "Cinematic Horizontal Flares" },
  { id: "50mm Natural", label: "50mm Natural", sub: "Standard Eye-Level" },
  { id: "100mm Macro", label: "100mm Macro", sub: "Extreme Facet Detail" },
];

const APERTURES = [
  { id: "None", label: "None (Auto)" },
  { id: "f/1.2", label: "f/1.2 Ultra Bokeh" },
  { id: "f/2.8", label: "f/2.8 Portrait" },
  { id: "f/8", label: "f/8 Landscape" },
  { id: "f/16", label: "f/16 Deep Field" },
];

const LIGHTING_PRESETS = [
  { id: "None", label: "None", desc: "Follow prompt" },
  { id: "Golden Hour Sunlight", label: "Golden Hour", desc: "Warm Low-Angle Sun" },
  { id: "Volumetric God Rays", label: "God Rays", desc: "Hazy Atmospheric Beams" },
  { id: "Studio Softbox Lighting", label: "Studio Softbox", desc: "Clean Diffused Fashion" },
  { id: "Cyberpunk Neon Lighting", label: "Cyberpunk Neon", desc: "Dual-Tone Blue & Magenta" },
  { id: "Moody Low-Key Chiaroscuro", label: "Chiaroscuro", desc: "High Contrast Rim Light" },
];

const FILM_STOCKS = [

  { id: "None", label: "None" },

  { id: "Kodak Portra 400", label: "Portra 400" },

  { id: "Kodak Vision3 500T", label: "Vision3 500T" },

  { id: "Fujifilm Pro 400H", label: "Fuji 400H" },

  { id: "Ilford HP5 black and white", label: "Ilford HP5 B&W" },

  { id: "CineStill 800T", label: "CineStill 800T" },

];



const INSPIRATION_PROMPTS = [
  {
    title: "Cinematic Portrait",
    prompt: "35mm film portrait of a futuristic cyberpunk traveler in rainy Tokyo, neon reflections on wet jacket, volumetric steam, f/1.4 shallow depth of field, 8k raw detail",
  },
  {
    title: "Classical Sculpture",
    prompt: "Hyperrealistic marble bust of Apollo emerging from dark liquid glass, fractures inlaid with 24k gold leaf, dramatic chiaroscuro studio rim lighting",
  },
  {
    title: "Architectural Pavilion",
    prompt: "Minimalist concrete and glass cantilevered pavilion floating over alpine mountain mist at twilight, interior warm glowing lights, architectural photography",
  },
  {
    title: "Emerald Macro Facets",
    prompt: "Cinematic extreme macro of an uncut Colombian emerald gemstone, internal crystalline refraction, subtle gold flecks, ethereal caustics, master studio lighting",
  },
];

export default function ImageStudioPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const isInsideStudio = pathname?.startsWith("/studio");

  // Character Locking & Active Persona Sync
  const [activeCharacter, setActiveCharacterState] = useState<CharacterData | null>(null);

  // Agentic Multi-Pose States
  const [agenticPlan, setAgenticPlan] = useState<any | null>(null);
  const [isPlanningAgentic, setIsPlanningAgentic] = useState(false);
  const [isGeneratingAgentic, setIsGeneratingAgentic] = useState(false);
  const [agenticResults, setAgenticResults] = useState<any | null>(null);
  const [showAgenticDrawer, setShowAgenticDrawer] = useState(false);

  // Studio Mode: 'text_to_image' | 'image_variations' | 'image_editor'
  const [studioMode, setStudioModeState] = useState<"text_to_image" | "image_variations" | "image_editor">(() => {
    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        const m = params.get("mode");
        if (m === "image_editor" || m === "image_variations" || m === "text_to_image") return m;
        const saved = sessionStorage.getItem("omnistudio_image_mode");
        if (saved === "image_editor" || saved === "image_variations" || saved === "text_to_image") return saved as any;
      } catch {}
    }
    return "text_to_image";
  });

  const setStudioMode = useCallback((mode: "text_to_image" | "image_variations" | "image_editor") => {
    setStudioModeState(mode);
    try {
      if (typeof window !== "undefined") {
        sessionStorage.setItem("omnistudio_image_mode", mode);
        const url = new URL(window.location.href);
        if (url.searchParams.get("mode") !== mode) {
          url.searchParams.set("mode", mode);
          window.history.replaceState(null, "", url.toString());
        }
      }
    } catch {}
  }, []);

  // Core Prompt & Settings
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState("gpt-image-2");
  const [quality, setQuality] = useState("hd");
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const [resolution, setResolution] = useState("2k");
  const [lens, setLens] = useState("Auto");
  const [aperture, setAperture] = useState("None");
  const [lighting, setLighting] = useState("None");
  const [filmStock, setFilmStock] = useState("None");
  const [cfgScale, setCfgScale] = useState(7.5);
  const [samplingSteps, setSamplingSteps] = useState(30);
  const [seed, setSeed] = useState("");
  const [imageCount, setImageCount] = useState<number>(1); // 1, 2, 4
  const [negativePrompt, setNegativePrompt] = useState("");
  const [showNegativePrompt, setShowNegativePrompt] = useState(false);
  const [showAdvancedOptics, setShowAdvancedOptics] = useState(false);

  // Popover Toggles for Floating Bottom Dock
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [ratioPopoverOpen, setRatioPopoverOpen] = useState(false);
  const [qualityPopoverOpen, setQualityPopoverOpen] = useState(false);
  const [resolutionPopoverOpen, setResolutionPopoverOpen] = useState(false);
  const [opticsPopoverOpen, setOpticsPopoverOpen] = useState(false);
  const [modelSearchQuery, setModelSearchQuery] = useState("");

  // Guide Modal State
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  const [promptVaultOpen, setPromptVaultOpen] = useState(false);

  // Status & Single/Multi Result
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [animateMenuOpen, setAnimateMenuOpen] = useState(false);

  // AI Metadata Inspection & Cleaning State
  const [showMetadataInspector, setShowMetadataInspector] = useState(false);
  const [cleaningMetadata, setCleaningMetadata] = useState(false);
  const [metadataStealthMode, setMetadataStealthMode] = useState(true);
  const [cleanMetadataSuccessMessage, setCleanMetadataSuccessMessage] = useState<string | null>(null);
  const [inspectedMetadata, setInspectedMetadata] = useState<any | null>(null);
  const [loadingMetadataInspect, setLoadingMetadataInspect] = useState(false);

  // Image-to-Image / Variations State
  const [refImageFile, setRefImageFile] = useState<File | null>(null);
  const [refImageUrl, setRefImageUrl] = useState("");
  const [uploadingRef, setUploadingRef] = useState(false);
  const [variationStrength, setVariationStrength] = useState(0.65);
  const [batchSize, setBatchSize] = useState(1);
  const [styleExploration, setStyleExploration] = useState(true);
  const [variationsResult, setVariationsResult] = useState<any>(null);
  const [loadingVariations, setLoadingVariations] = useState(false);

  // Multi-Reference & Character Consistency State (Matching user screenshot media_1789093591015.png)
  const [refImages, setRefImages] = useState<Array<{ url: string; name: string }>>([]);
  const [uploadingMultiRef, setUploadingMultiRef] = useState(false);
  const [lockFace, setLockFace] = useState(true);
  const [lockDress, setLockDress] = useState(true);
  const [lockJewelry, setLockJewelry] = useState(true);
  const [lockBackground, setLockBackground] = useState(false);
  const [advancedSettingsOpen, setAdvancedSettingsOpen] = useState(false);
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [applyBrandKit, setApplyBrandKit] = useState(false); // Default OFF
  const [referenceDrawerOpen, setReferenceDrawerOpen] = useState(false);
  const [showAdvancedInfo, setShowAdvancedInfo] = useState(false);
  const [showJewellerySuite, setShowJewellerySuite] = useState(false);
  const [savedPresetsList, setSavedPresetsList] = useState<Array<any>>([]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("omnistudio_image_presets");
      if (stored) setSavedPresetsList(JSON.parse(stored));
    } catch {}
  }, []);

  const handleLoadPreset = (preset: any) => {
    if (preset.cfgScale !== undefined) setCfgScale(preset.cfgScale);
    if (preset.samplingSteps !== undefined) setSamplingSteps(preset.samplingSteps);
    if (preset.variationStrength !== undefined) setVariationStrength(preset.variationStrength);
    if (preset.styleExploration !== undefined) setStyleExploration(preset.styleExploration);
    if (preset.model) setModel(preset.model);
    if (preset.aspectRatio) setAspectRatio(preset.aspectRatio);
    if (preset.negativePrompt) setNegativePrompt(preset.negativePrompt);
  };

  const handleDeletePreset = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const updated = savedPresetsList.filter((p) => p.id !== id);
      setSavedPresetsList(updated);
      localStorage.setItem("omnistudio_image_presets", JSON.stringify(updated));
    } catch {}
  };
  const multiRefFileInputRef = useRef<HTMLInputElement>(null);

  const handleMultiRefUpload = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (!fileArray.length) return;
    setUploadingMultiRef(true);
    setMultiRefUploadProgress(0);
    try {
      for (let i = 0; i < fileArray.length; i++) {
        const file = fileArray[i];
        if (file.size > 25 * 1024 * 1024) {
          alert(`File ${file.name} exceeds 25MB limit.`);
          continue;
        }
        const res = await api.uploadWithProgress<any>("/api/image/upload-reference", file, "file", (pct) => {
          const overall = Math.round(((i * 100) + pct) / fileArray.length);
          setMultiRefUploadProgress(overall);
        });
        if (res?.url) {
          setRefImages((prev) => [...prev, { url: res.url, name: file.name }]);
          setRefImageUrl((prev) => prev || res.url);
        }
      }
    } catch (err: any) {
      alert(err?.message || "Failed to upload reference image");
    } finally {
      setUploadingMultiRef(false);
      setMultiRefUploadProgress(0);
    }
  };

  const removeRefImage = (index: number) => {
    setRefImages((prev) => {
      const next = prev.filter((_, i) => i !== index);
      setRefImageUrl(next.length > 0 ? next[0].url : "");
      return next;
    });
  };

  const clearAllRefImages = () => {
    setRefImages([]);
    setRefImageUrl("");
  };

  // @ Mention Autocomplete States for Vault Assets & Direct Upload
  const [mentionMenuOpen, setMentionMenuOpen] = useState<boolean>(false);
  const [mentionQuery, setMentionQuery] = useState<string>("");
  const [mentionAnchor, setMentionAnchor] = useState<{ start: number; end: number } | null>(null);

  const insertMentionTag = (tagWithAt: string) => {
    const cleanTag = tagWithAt.startsWith("@") ? tagWithAt : `@${tagWithAt}`;
    if (mentionAnchor && promptTextareaRef.current) {
      const before = prompt.substring(0, mentionAnchor.start);
      const after = prompt.substring(mentionAnchor.end);
      const updated = `${before}${cleanTag} ${after}`;
      setPrompt(updated);
      setMentionMenuOpen(false);
      setMentionAnchor(null);
      setTimeout(() => {
        if (promptTextareaRef.current) {
          promptTextareaRef.current.focus();
          const nextPos = before.length + cleanTag.length + 1;
          promptTextareaRef.current.setSelectionRange(nextPos, nextPos);
        }
      }, 10);
    } else {
      setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${cleanTag} ` : `${cleanTag} `));
      setMentionMenuOpen(false);
      setMentionAnchor(null);
      if (promptTextareaRef.current) {
        promptTextareaRef.current.focus();
      }
    }
  };

  const handleSelectMention = (item: MentionCandidate) => {
    const alreadyInRefs = refImages.some((r) => r.url === item.url);
    if (!alreadyInRefs) {
      setRefImages((prev) => [...prev, { url: item.url, name: item.filename }]);
      if (!refImageUrl) setRefImageUrl(item.url);
    }
    insertMentionTag(item.tag);
  };

  // Image Precision Editor State
  const [editorImageFile, setEditorImageFile] = useState<File | null>(null);
  const [editorImageUrl, setEditorImageUrl] = useState<string>("");
  const [editorBrightness, setEditorBrightness] = useState<number>(0); // -50 to 50
  const [editorContrast, setEditorContrast] = useState<number>(0); // -50 to 50
  const [editorSaturation, setEditorSaturation] = useState<number>(0); // -50 to 50
  const [editorSharpness, setEditorSharpness] = useState<number>(0); // 0 to 100
  const [editorFilter, setEditorFilter] = useState<string>("none"); // none, cinematic, noir, cyberpunk, vintage, editorial, golden_hour, vibrant, pastel
  const [editorCropRatio, setEditorCropRatio] = useState<string>("original"); // original, 16:9, 9:16, 1:1, 4:3, 3:4, 21:9
  const [editorUpscale, setEditorUpscale] = useState<boolean>(false);
  const [uploadingEditorImage, setUploadingEditorImage] = useState<boolean>(false);
  const [editorUploadProgress, setEditorUploadProgress] = useState<number>(0);
  const [refUploadProgress, setRefUploadProgress] = useState<number>(0);
  const [multiRefUploadProgress, setMultiRefUploadProgress] = useState<number>(0);
  const [isEditorDragOver, setIsEditorDragOver] = useState<boolean>(false);
  const [processingImageEdit, setProcessingImageEdit] = useState<boolean>(false);
  const editorFileInputRef = useRef<HTMLInputElement>(null);
  const quickUploadInputRef = useRef<HTMLInputElement>(null);

  // New HSL, Color Temp, Curves, Text, Resize & Compression States
  const [editorHue, setEditorHue] = useState<number>(0); // -180 to 180
  const [editorLightness, setEditorLightness] = useState<number>(0); // -50 to 50
  const [editorTemperature, setEditorTemperature] = useState<number>(0); // -100 to 100 (warm/cool)
  const [editorTint, setEditorTint] = useState<number>(0); // -100 to 100 (green/magenta)
  const [editorCurvePreset, setEditorCurvePreset] = useState<string>("linear"); // linear, s_curve, matte, high_contrast, moody
  const [editorTextOverlay, setEditorTextOverlay] = useState<string>("");
  const [editorTextPosition, setEditorTextPosition] = useState<string>("bottom"); // top, center, bottom
  const [editorTextColor, setEditorTextColor] = useState<string>("#ffffff");
  const [editorTextSize, setEditorTextSize] = useState<number>(36);
  const [editorResizeEnabled, setEditorResizeEnabled] = useState<boolean>(false);
  const [editorWidth, setEditorWidth] = useState<number>(1920);
  const [editorHeight, setEditorHeight] = useState<number>(1080);
  const [editorLockAspectRatio, setEditorLockAspectRatio] = useState<boolean>(true);
  const [editorCompressionQuality, setEditorCompressionQuality] = useState<number>(92);
  const [editorOutputFormat, setEditorOutputFormat] = useState<string>("png"); // png, jpeg, webp
  const [editorActiveTab, setEditorActiveTab] = useState<"ai_tools" | "filters" | "hsl" | "curves" | "text" | "resize" | "export">("ai_tools");
  const [promptDockCollapsed, setPromptDockCollapsed] = useState<boolean>(false);
  const [dockWidthMode, setDockWidthMode] = useState<"compact" | "standard" | "full">("standard");
  const [downloadingMaster, setDownloadingMaster] = useState(false);
  const [lastExportedResult, setLastExportedResult] = useState<any>(null);

  // Brand Kit, Social Repurposer, Before/After & AI Tools State
  const [brandKitModalOpen, setBrandKitModalOpen] = useState(false);
  const [socialModalOpen, setSocialModalOpen] = useState(false);
  const [socialMediaUrl, setSocialMediaUrl] = useState<string>("");
  const [originalEditorImageUrl, setOriginalEditorImageUrl] = useState<string>("");
  const [showBeforeAfter, setShowBeforeAfter] = useState<boolean>(false);
  const [processingBgRemoval, setProcessingBgRemoval] = useState<boolean>(false);
  const [bgRemovalProgress, setBgRemovalProgress] = useState<number>(0);
  const [bgRemovalModel, setBgRemovalModel] = useState<"birefnet-general" | "u2net">("u2net");
  const [processingRelight, setProcessingRelight] = useState<boolean>(false);
  const [processingFaceRestore, setProcessingFaceRestore] = useState<boolean>(false);
  const [processingOutpaint, setProcessingOutpaint] = useState<boolean>(false);
  const [relightPreset, setRelightPreset] = useState<string>("golden_hour");
  const [relightIntensity, setRelightIntensity] = useState<number>(0.8);
  const [outpaintAspect, setOutpaintAspect] = useState<string>("16:9");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("omnistudio_sidebar_collapsed") === "true";
      } catch {}
    }
    return false;
  });

  useEffect(() => {
    const handleCollapse = () => setIsSidebarCollapsed(true);
    const handleExpand = () => setIsSidebarCollapsed(false);
    const handleToggle = () => setIsSidebarCollapsed((prev) => !prev);
    window.addEventListener("omnistudio:collapse-sidebar", handleCollapse);
    window.addEventListener("omnistudio:expand-sidebar", handleExpand);
    window.addEventListener("omnistudio:toggle-sidebar", handleToggle);
    return () => {
      window.removeEventListener("omnistudio:collapse-sidebar", handleCollapse);
      window.removeEventListener("omnistudio:expand-sidebar", handleExpand);
      window.removeEventListener("omnistudio:toggle-sidebar", handleToggle);
    };
  }, []);

  // Vault Picker Modal State
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultImages, setVaultImages] = useState<any[]>([]);
  const [loadingVault, setLoadingVault] = useState(false);
  const [vaultPickerTarget, setVaultPickerTarget] = useState<"reference" | "editor">("reference");
  const [vaultSearch, setVaultSearch] = useState("");

  // Safeguard Confirmation Modal State
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmDetails, setConfirmDetails] = useState<GenerationConfirmDetails | null>(null);

  // Real-Time Progress States
  const [progress, setProgress] = useState(0);
  const [stageTitle, setStageTitle] = useState("DIFFUSION SAMPLER");
  const [statusMessage, setStatusMessage] = useState("Conditioning text latents...");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [telemetryLogs, setTelemetryLogs] = useState<LogEntry[]>([]);

  // Dynamic Models State
  const [availableModels, setAvailableModels] = useState<ModelOption[]>(DIFFUSION_MODELS);

  useEffect(() => {
    // Fetch active model status from backend based on available API keys
    api.getImageModels()
      .then((data: any) => {
        if (data && data.models && Array.isArray(data.models)) {
          const activeMap = new Map<string, boolean>(
            data.models.map((m: { id: string; active?: boolean }) => [m.id, Boolean(m.active)])
          );
          setAvailableModels((prev: ModelOption[]) =>
            prev.map((m: ModelOption) => ({
              ...m,
              active: activeMap.has(m.value) ? Boolean(activeMap.get(m.value)) : false,
            }))
          );
        }
      })
      .catch((e: unknown) => console.error("Failed to fetch model status", e));
  }, []);

  // Load Studio Preferences from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem("omnistudio_preferences");
      if (saved) {
        const p = JSON.parse(saved);
        if (p.defaultImageModel) setModel(p.defaultImageModel);
        if (p.defaultResolution) setResolution(p.defaultResolution);
        if (p.defaultAspectRatio) setAspectRatio(p.defaultAspectRatio);
      }
    } catch {}
  }, []);

  // Close popovers on click outside
  const dockRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Unmount cleanup for progress intervals
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  // Hydration ref for localStorage persistence
  const hasHydrated = useRef(false);

  // Restore draft from localStorage on mount (URL query params take precedence)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const draft = loadStudioDraft("image_studio", {
        prompt: "",
        model: "gpt-image-2",
        quality: "hd",
        aspectRatio: "16:9",
        resolution: "2k",
        lens: "Auto",
        aperture: "None",
        lighting: "None",
        filmStock: "None",
        cfgScale: 7.5,
        samplingSteps: 30,
        imageCount: 1,
        negativePrompt: "",
        studioMode: "text_to_image" as "text_to_image" | "image_variations" | "image_editor",
        lockFace: true,
        lockDress: true,
        lockJewelry: true,
        lockBackground: false,
        applyBrandKit: false,
      });

      const params = new URLSearchParams(window.location.search);
      const urlPrompt = params.get("prompt");
      if (urlPrompt && urlPrompt.trim()) {
        setPrompt(urlPrompt.trim());
      } else if (draft.prompt) {
        setPrompt(draft.prompt);
      }

      if (draft.model) setModel(draft.model);
      if (draft.quality) setQuality(draft.quality);
      if (draft.aspectRatio) setAspectRatio(draft.aspectRatio);
      if (draft.resolution) setResolution(draft.resolution);
      if (draft.lens) setLens(draft.lens);
      if (draft.aperture) setAperture(draft.aperture);
      if (draft.lighting) setLighting(draft.lighting);
      if (draft.filmStock) setFilmStock(draft.filmStock);
      if (draft.cfgScale) setCfgScale(draft.cfgScale);
      if (draft.samplingSteps) setSamplingSteps(draft.samplingSteps);
      if (draft.imageCount) setImageCount(draft.imageCount);
      if (draft.negativePrompt) setNegativePrompt(draft.negativePrompt);
      if (draft.studioMode) setStudioMode(draft.studioMode);
      if (typeof draft.lockFace === "boolean") setLockFace(draft.lockFace);
      if (typeof draft.lockDress === "boolean") setLockDress(draft.lockDress);
      if (typeof draft.lockJewelry === "boolean") setLockJewelry(draft.lockJewelry);
      if (typeof draft.lockBackground === "boolean") setLockBackground(draft.lockBackground);
      if (typeof draft.applyBrandKit === "boolean") setApplyBrandKit(draft.applyBrandKit);

      const urlMode = params.get("mode");
      const urlEditorImage = params.get("editor_image");
      if (urlMode === "image_editor" || urlEditorImage) {
        setStudioMode("image_editor");
        setPromptDockCollapsed(true);
        if (urlEditorImage && urlEditorImage.trim()) {
          const cleanEd = urlEditorImage.trim();
          setEditorImageUrl(cleanEd);
          setOriginalEditorImageUrl(cleanEd);
        }
      }

      const urlImage = params.get("input_image") || params.get("image") || params.get("source");
      if (urlImage && urlImage.trim()) {
        const cleanUrl = urlImage.trim();
        setRefImageUrl(cleanUrl);
        setResult({ success: true, url: cleanUrl, local_path: cleanUrl });
        if (urlMode === "image_editor") {
          setEditorImageUrl(cleanUrl);
          setOriginalEditorImageUrl(cleanUrl);
        }
      }

      hasHydrated.current = true;
    }
  }, []);

  // Restore completed background job on mount or return to page
  useEffect(() => {
    try {
      const lastJob = getLastCompletedJob("image");
      if (lastJob && lastJob.data?.result) {
        setResult(lastJob.data.result);
        if (lastJob.data.prompt && !prompt) {
          setPrompt(lastJob.data.prompt);
        }
        setStatusMessage("Restored artwork from background generation.");
        dismissCompletedJob(lastJob.id);
      }
    } catch {}
  }, []);

  // Persist draft to localStorage whenever settings or prompt change
  useEffect(() => {
    if (!hasHydrated.current) return;
    saveStudioDraftDebounced("image_studio", {
      prompt,
      model,
      quality,
      aspectRatio,
      resolution,
      lens,
      aperture,
      lighting,
      filmStock,
      cfgScale,
      samplingSteps,
      imageCount,
      negativePrompt,
      studioMode,
      lockFace,
      lockDress,
      lockJewelry,
      lockBackground,
      applyBrandKit,
    });
  }, [
    prompt,
    model,
    quality,
    aspectRatio,
    resolution,
    lens,
    aperture,
    lighting,
    filmStock,
    cfgScale,
    samplingSteps,
    imageCount,
    negativePrompt,
    studioMode,
    lockFace,
    lockDress,
    lockJewelry,
    lockBackground,
    applyBrandKit,
  ]);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-popover-content="true"]') && !target.closest('[data-popover-trigger="true"]')) {
        closeAllPopovers();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Sync active locked character and URL query params
  useEffect(() => {
    const char = getActiveCharacter();
    if (char) {
      setActiveCharacterState(char);
      if (char.imageUrl && !refImageUrl) {
        setRefImageUrl(char.imageUrl);
      }
    }

    const handleCharSync = () => {
      const updated = getActiveCharacter();
      setActiveCharacterState(updated);
    };
    window.addEventListener("omnistudio:active_character_updated", handleCharSync);

    const charName = searchParams?.get("character_name");
    const refImg = searchParams?.get("ref_image");
    if (refImg) {
      setRefImageUrl(refImg);
    }
    if (charName) {
      setPrompt(`is image ka use karo or isi ka use karke exactly same face sab kuch same, or 10 multiple different pose image generate karo character: ${charName}`);
    }

    const sMode = searchParams?.get("mode");
    const sEditorImg = searchParams?.get("editor_image") || (sMode === "image_editor" ? (searchParams?.get("image") || searchParams?.get("source")) : null);
    if (sMode === "image_editor" || sEditorImg) {
      setStudioMode("image_editor");
      setPromptDockCollapsed(true);
      if (sEditorImg) {
        setEditorImageUrl(sEditorImg);
        setOriginalEditorImageUrl(sEditorImg);
      }
    } else if (sMode === "image_variations") {
      setStudioMode("image_variations");
    } else if (sMode === "text_to_image") {
      setStudioMode("text_to_image");
    } else {
      try {
        const saved = sessionStorage.getItem("omnistudio_image_mode");
        if (saved === "image_editor" || saved === "image_variations" || saved === "text_to_image") {
          setStudioMode(saved as any);
          if (saved === "image_editor") setPromptDockCollapsed(true);
        }
      } catch {}
    }

    return () => {
      window.removeEventListener("omnistudio:active_character_updated", handleCharSync);
    };
  }, [searchParams]);

  const isAgenticPrompt = Boolean(
    (prompt && (
      prompt.toLowerCase().includes("pose") ||
      prompt.toLowerCase().includes("poses") ||
      prompt.toLowerCase().includes("different") ||
      prompt.toLowerCase().includes("multiple") ||
      prompt.toLowerCase().includes("same face") ||
      prompt.toLowerCase().includes("alag alag") ||
      prompt.toLowerCase().includes("10") ||
      prompt.toLowerCase().includes("consistent") ||
      prompt.toLowerCase().includes("consistency")
    )) || activeCharacter
  );

  const closeAllPopovers = () => {
    setModelPopoverOpen(false);
    setRatioPopoverOpen(false);
    setQualityPopoverOpen(false);
    setResolutionPopoverOpen(false);
    setOpticsPopoverOpen(false);
  };

  const isShiftedLeft = false;
  const isAnyModalOpen = showJewellerySuite || promptVaultOpen || brandKitModalOpen || howItWorksOpen || socialModalOpen || vaultOpen || confirmModalOpen || lightboxOpen;

  // Auto-resize prompt textarea so the full prompt is visible without clipping
  const promptTextareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (promptTextareaRef.current) {
      promptTextareaRef.current.style.height = "auto";
      const scrollH = promptTextareaRef.current.scrollHeight;
      const minH = isShiftedLeft ? 80 : 64;
      const maxH = isShiftedLeft ? 260 : 180;
      promptTextareaRef.current.style.height = `${Math.min(Math.max(scrollH, minH), maxH)}px`;
    }
  }, [prompt, isShiftedLeft]);

  // Auto-collapse prompt dock when switching to Image Editor canvas
  useEffect(() => {
    if (studioMode === "image_editor") {
      setPromptDockCollapsed(true);
    }
  }, [studioMode]);

  // Model details
  const activeModel = DIFFUSION_MODELS.find((m) => m.value === model) || DIFFUSION_MODELS[0];

  // Batch count stepper handlers
  const handleBatchIncrement = () => {
    if (imageCount === 1) setImageCount(2);
    else if (imageCount === 2) setImageCount(4);
    else setImageCount(1);
  };

  const handleBatchDecrement = () => {
    if (imageCount === 4) setImageCount(2);
    else if (imageCount === 2) setImageCount(1);
    else setImageCount(4);
  };

  // Safeguard Spend Confirmation Modal
  const requestImageConfirm = () => {
    if (!prompt.trim() && studioMode === "text_to_image") return;
    if (!refImageUrl && studioMode === "image_variations") return;

    const isFree = false;
    const baseUsd = model === "gpt-image-2" ? 0.040 : model === "gpt-image-1" ? 0.035 : 0.020;
    const costUsd = baseUsd * (studioMode === "text_to_image" ? imageCount : batchSize);
    const costInr = Math.round(costUsd * 83.5 * 100) / 100;

    setConfirmDetails({
      serviceType: "image",
      modelName: activeModel.label,
      provider: model.includes("gpt") || model.includes("dall") ? "OpenAI Flagship" : model.includes("imagen") ? "Google DeepMind" : "Replicate Diffusion",
      isFree,
      costUsd,
      costInr,
      prompt: studioMode === "text_to_image" ? prompt.trim() : `Reference: ${refImageUrl.split("/").pop()}`,
      specs: {
        dimensions: aspectRatio,
        resolution,
        quality,
        batchCount: `${studioMode === "text_to_image" ? imageCount : batchSize} variation(s)`,
        lens,
      },
    });

    let shouldSkipModal = false;
    try {
      const savedPrefs = localStorage.getItem("omnistudio_preferences");
      if (savedPrefs && JSON.parse(savedPrefs).skipConfirmModal) shouldSkipModal = true;
    } catch {}

    if (shouldSkipModal) {
      if (studioMode === "text_to_image") generate();
      else generateBulkVariations();
      return;
    }

    setConfirmModalOpen(true);
  };

  // AI Prompt Enhancer Copilot
  const [enhancingPrompt, setEnhancingPrompt] = useState(false);
  // 1-Click Instant Style Preset Modifiers (Zero AI latency, never triggers Improve Enhancing)
  const handleApplyPromptModifier = (stylePreset: string) => {
    const styleModifiers: Record<string, string> = {
      more_realistic: "8K photography, Hasselblad H6D-100c, 85mm f/1.4 lens, natural daylight, raw authentic textures, micro-details, hyper-realistic documentary quality",
      more_cinematic: "shot on 35mm Arri Alexa LF, anamorphic lens flare, shallow depth of field, dramatic atmospheric haze, cinematic rim light, Hollywood color grade",
      more_luxury: "ultra-luxury high-end commercial aesthetic, opulent materials, gold caustics, architectural luxury lighting, pristine reflections, Vogue editorial",
      more_fashion: "Paris Fashion Week haute couture, Profoto softbox studio lighting, dramatic angles, avant-garde styling, crisp rim light, Harper's Bazaar cover",
      more_commercial: "crisp commercial product advertising, clean high-key studio lighting, flawless pristine surfaces, sharp macro focus, vibrant commercial color grade",
      more_viral: "high-energy dynamic composition, dramatic perspective, punchy saturated colors, eye-catching visual hook, trending TikTok & Instagram viral aesthetic"
    };

    const mod = styleModifiers[stylePreset] || "cinematic lighting, photorealistic 8k";
    const current = prompt.trim();
    if (!current) {
      setPrompt(mod);
      return;
    }
    // Prevent duplicate appending
    if (current.toLowerCase().includes(mod.slice(0, 20).toLowerCase())) {
      return;
    }
    setPrompt(`${current}, ${mod}`);
  };

  // Dedicated AI Prompt Copilot (Triggered ONLY by 'Improve Prompt' wand button)
  const enhancePromptText = async () => {
    const current = prompt.trim();
    if (!current || enhancingPrompt) return;
    setEnhancingPrompt(true);
    try {
      const data = await api.enhancePrompt({ prompt: current, enhance_style: "more_cinematic", style: "more_cinematic" });
      const enhancedText = data?.enhanced || data?.enhanced_prompt;
      if (enhancedText) {
        setPrompt(enhancedText);
      }
    } catch (err) {
      console.error("AI Enhance error:", err);
    } finally {
      setEnhancingPrompt(false);
    }
  };

  // Single or Multi-Variation Generation
  const generate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setResult(null);
    setSelectedImageIndex(0);
    setProgress(15);
    setStageTitle("01 • Initializing Synthesis Engine");
    setStatusMessage(`Dispatching prompt to ${activeModel.label}...`);
    setElapsedSeconds(0);
    const nowTime = new Date().toTimeString().split(" ")[0];
    setTelemetryLogs([
      { timestamp: nowTime, message: `Dispatched synthesis request on model: ${activeModel.label} (Batch Count: ${imageCount})` },
      { timestamp: nowTime, message: `Configured specs: ${aspectRatio} aspect ratio, ${resolution}, ${quality.toUpperCase()} quality` },
    ]);

    const startTimestamp = Date.now();
    const jobId = `img_${startTimestamp}`;
    startActiveJob(jobId, "image", "/image", `Canvas: ${prompt.trim().slice(0, 32)}...`, {
      prompt: prompt.trim(),
      model,
      aspectRatio,
    });

    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTimestamp) / 1000);
      setElapsedSeconds(elapsed);
      const curProg = Math.min(15 + elapsed * 5, 96);
      updateActiveJob(jobId, { progress: curProg });
      if (elapsed === 2) {
        setProgress(50);
        setStageTitle("02 • Neural Cloud Diffusion");
        setStatusMessage(`Rendering scene with optics (${lens && lens !== "Auto" ? lens : "Auto lens"}, ${aperture && aperture !== "None" ? aperture : "Auto aperture"})...`);
        setTelemetryLogs((prev) => [
          ...prev,
          { timestamp: new Date().toTimeString().split(" ")[0], message: `Applying lighting & style: ${lighting || "Natural Studio"} • ${filmStock || "Cinematic"}` },
        ]);
      } else if (elapsed === 5) {
        setProgress(80);
        setStageTitle("03 • Finalizing High-Res Render");
        setStatusMessage(`Receiving generated frame and saving to secure storage...`);
        setTelemetryLogs((prev) => [
          ...prev,
          { timestamp: new Date().toTimeString().split(" ")[0], message: `Processing render output stream...` },
        ]);
      } else if (elapsed >= 7 && elapsed < 25) {
        setProgress((prev) => Math.min(prev + 2, 96));
      }
    }, 1000);

    try {
      const sizeMap: Record<string, string> = {
        "16:9": "1792x1024",
        "9:16": "1024x1792",
        "1:1": "1024x1024",
        "4:3": "1536x1152",
        "21:9": "1536x640",
      };
      const sizeParam = sizeMap[aspectRatio] || "1792x1024";

      let finalPromptText = prompt.trim();
      let finalNegativePrompt = negativePrompt.trim();

      // Multi-Reference & Character Consistency Modulation
      if (refImages.length > 0) {
        const consistencyDirectives: string[] = [];
        const negDirectives: string[] = [];
        if (lockFace) {
          consistencyDirectives.push("exact facial geometry and likeness matching reference character");
          negDirectives.push("morphed face, distorted facial features, changing face identity");
        }
        if (lockDress) {
          consistencyDirectives.push("exact clothing costume, wardrobe silhouette and fabric texture matching reference");
          negDirectives.push("changing clothes, different dress, wrong wardrobe");
        }
        if (lockJewelry) {
          consistencyDirectives.push("consistent jewelry ornaments, accessories, and necklace matching reference");
          negDirectives.push("missing jewelry, changed jewelry");
        }
        if (lockBackground) {
          consistencyDirectives.push("consistent background environment, architectural backdrop, and scene lighting");
        }
        if (consistencyDirectives.length > 0) {
          finalPromptText += ` [Character Consistency: ${consistencyDirectives.join("; ")}].`;
        }
        if (negDirectives.length > 0) {
          finalNegativePrompt = finalNegativePrompt
            ? `${finalNegativePrompt}, ${negDirectives.join(", ")}`
            : negDirectives.join(", ");
        }
      }

      try {
        const savedPrefs = localStorage.getItem("omnistudio_preferences");
        if (savedPrefs) {
          const p = JSON.parse(savedPrefs);
          if (p.enablePromptDirective && p.promptDirective) {
            finalPromptText = `${finalPromptText}, ${p.promptDirective}`;
          }
        }
      } catch {}

      const data = await api.generateImage({
        prompt: finalPromptText,
        negative_prompt: finalNegativePrompt,
        model,
        size: sizeParam,
        aspect_ratio: aspectRatio,
        resolution,
        quality,
        style: "cinematic",
        enhance_prompt: false,
        lens: lens !== "Auto" ? lens : undefined,
        aperture: aperture !== "None" ? aperture : undefined,
        lighting: lighting !== "None" ? lighting : undefined,
        film_stock: filmStock !== "None" ? filmStock : undefined,
        cfg_scale: cfgScale,
        sampling_steps: samplingSteps,
        seed: seed ? parseInt(seed, 10) : undefined,
        count: imageCount,
        apply_brand_kit: applyBrandKit,
      });

      setResult(data);
      if (data && data.success) {
        completeActiveJob(jobId, { result: data, prompt: prompt.trim() });
        setProgress(100);
        setStageTitle("CANVAS DIFFUSION COMPLETE");
        setStatusMessage("Visual canvas synthesized successfully!");
        setTelemetryLogs((prev) => [
          ...prev,
          {
            timestamp: new Date().toTimeString().split(" ")[0],
            message: `Render complete: ${data.filename || (data.images && data.images.length + " variations")}`,
          },
        ]);
      } else {
        updateActiveJob(jobId, { status: "failed" });
      }
    } catch (e: any) {
      updateActiveJob(jobId, { status: "failed" });
      setResult({ success: false, error: e.message });
      setTelemetryLogs((prev) => [
        ...prev,
        { timestamp: new Date().toTimeString().split(" ")[0], message: `Error: ${e.message}` },
      ]);
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setLoading(false);
    }
  };

  // Image-to-Image Variations Generation
  const generateBulkVariations = async () => {
    if (!refImageUrl) return;
    setLoadingVariations(true);
    setVariationsResult(null);
    setProgress(15);
    setStageTitle("01 • Reference Latent Encoding");
    setStatusMessage(`Encoding source image features at strength ${variationStrength}...`);
    setElapsedSeconds(0);
    const nowTime = new Date().toTimeString().split(" ")[0];
    setTelemetryLogs([
      { timestamp: nowTime, message: `Generating ${batchSize}x batch variations from reference...` },
    ]);

    const startTimestamp = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTimestamp) / 1000);
      setElapsedSeconds(elapsed);
      if (elapsed === 1) {
        setProgress(40);
        setStageTitle("02 • Multi-Angle Camera Perturbation");
        setStatusMessage(`Calculating ${batchSize} alternate perspective vectors...`);
      } else if (elapsed === 3) {
        setProgress(75);
        setStageTitle("03 • Rendering Batch Keyframes");
        setStatusMessage(`Denoising ${batchSize} distinct variations...`);
      } else if (elapsed >= 5 && elapsed < 12) {
        setProgress((prev) => Math.min(prev + 3, 95));
      }
    }, 1000);

    try {
      const data = await api.generateVariations({
        reference_image_path: refImageUrl,
        prompt: prompt.trim(),
        batch_size: batchSize,
        variation_strength: variationStrength,
        style_exploration: styleExploration,
        aspect_ratio: aspectRatio,
        resolution,
      });
      setVariationsResult(data);
      if (data && data.success) {
        setProgress(100);
        setStageTitle("VARIATIONS COMPLETE");
        setStatusMessage(`Successfully generated ${data.total_generated || data.variations?.length || batchSize} variations!`);
      }
    } catch (e: any) {
      setVariationsResult({ success: false, error: e.message });
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setLoadingVariations(false);
    }
  };

  // Agentic Multi-Pose Planning
  const handlePlanAgenticPoses = async (customPrompt?: string) => {
    const effectiveRef = refImageUrl || (refImages.length > 0 ? refImages[0].url : "") || (activeCharacter?.imageUrl || undefined) || (result?.url || (result?.images?.[0]?.url || undefined));
    const p = (customPrompt || prompt).trim() || "Generate 10 diverse cinematic poses for this character with 100% consistent face identity";
    setIsPlanningAgentic(true);
    setProgress(20);
    setStageTitle("AGENTIC INTENT DECOMPOSITION");
    setStatusMessage("Creative Director Agent analyzing prompt & character likeness...");
    try {
      const res = await api.planAgenticPoses({
        prompt: p,
        reference_image_path: effectiveRef || undefined,
      });
      if (res?.success && res?.plan) {
        setAgenticPlan(res.plan);
        setShowAgenticDrawer(true);
      } else {
        alert(res?.error || "Failed to formulate Agentic Multi-Pose Plan");
      }
    } catch (e: any) {
      alert(`Agent planning failed: ${e.message}`);
    } finally {
      setIsPlanningAgentic(false);
    }
  };

  // Agentic Multi-Pose Batch Execution
  const handleExecuteAgenticPoses = async () => {
    if (!agenticPlan) return;
    const effectiveRef = refImageUrl || (refImages.length > 0 ? refImages[0].url : "") || (activeCharacter?.imageUrl || undefined) || (result?.url || (result?.images?.[0]?.url || undefined));
    setIsGeneratingAgentic(true);
    setAgenticResults(null);
    setProgress(10);
    setStageTitle("AGENTIC MULTI-POSE EXECUTION");
    setStatusMessage(`Generating ${agenticPlan.poses?.length || 10} consistent character poses...`);
    setElapsedSeconds(0);
    const startTimestamp = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTimestamp) / 1000);
      setElapsedSeconds(elapsed);
      setProgress((prev) => Math.min(prev + 3, 95));
    }, 1000);

    try {
      const res = await api.generateAgenticPoses({
        plan: agenticPlan,
        reference_image_path: effectiveRef || undefined,
        model: model,
        aspect_ratio: aspectRatio,
      });
      if (res?.success) {
        setAgenticResults(res);
        setProgress(100);
        setStageTitle("AGENTIC POSES DELIVERED");
        setStatusMessage(`Successfully created ${res.total_generated} character poses!`);
        setShowAgenticDrawer(false);
      } else {
        alert(res?.error || "Failed to generate poses");
      }
    } catch (e: any) {
      alert(`Pose generation error: ${e.message}`);
    } finally {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsGeneratingAgentic(false);
    }
  };

  // Upload reference image
  const handleRefFileUpload = async (file: File) => {
    setUploadingRef(true);
    setRefUploadProgress(0);
    try {
      const data = await api.uploadWithProgress<any>("/api/image/upload-reference", file, "file", (pct) => {
        setRefUploadProgress(pct);
      });
      if (data && (data.url || data.path)) {
        const url = data.url || data.path;
        setRefImageUrl(url);
      }
    } catch (e: any) {
      alert(`Upload failed: ${e.message}`);
    } finally {
      setUploadingRef(false);
      setRefUploadProgress(0);
    }
  };

  // Upload image for precision editing
  const handleEditorImageUpload = async (file: File) => {
    if (!file) return;
    setUploadingEditorImage(true);
    setEditorUploadProgress(0);
    try {
      const res = await api.uploadWithProgress<any>("/api/image/upload", file, "file", (pct) => {
        setEditorUploadProgress(pct);
      });
      const url = res?.url || (typeof res === "string" ? res : "");
      if (url) {
        setEditorImageUrl(url);
        setOriginalEditorImageUrl(url);
        setEditorImageFile(file);
        setStudioMode("image_editor");
        setPromptDockCollapsed(true);
        // Auto-collapse left sidebar so image canvas and controls have full width
        window.dispatchEvent(new CustomEvent("omnistudio:collapse-sidebar"));
      }
    } catch (err) {
      console.error("Failed to upload image for editing:", err);
    } finally {
      setUploadingEditorImage(false);
      setEditorUploadProgress(0);
    }
  };

  // Apply edits to image
  const handleApplyImageEdit = async () => {
    if (!editorImageUrl) return;
    setProcessingImageEdit(true);
    try {
      const cleanPath = editorImageUrl.split("?")[0].split("#")[0];
      const filename = cleanPath.split("/").pop() || "source_image.png";
      const res = await api.editImage({
        filename: filename,
        image_path: cleanPath,
        brightness: editorBrightness,
        contrast: editorContrast,
        saturation: editorSaturation,
        sharpness: editorSharpness,
        filter: editorFilter,
        aspect_ratio: editorCropRatio !== "original" ? editorCropRatio : undefined,
        upscale: editorUpscale,
        upscale_factor: editorUpscale ? 2 : 1,
        hue: editorHue,
        lightness: editorLightness,
        temperature: editorTemperature,
        tint: editorTint,
        curve_preset: editorCurvePreset !== "linear" ? editorCurvePreset : undefined,
        text_overlay: editorTextOverlay.trim() || undefined,
        text_position: editorTextPosition,
        text_color: editorTextColor,
        text_size: editorTextSize,
        resize_width: editorResizeEnabled ? editorWidth : undefined,
        resize_height: editorResizeEnabled ? editorHeight : undefined,
        compression_quality: editorCompressionQuality,
        output_format: editorOutputFormat,
      });
      if (res && res.success) {
        setResult(res);
        setPromptDockCollapsed(true);
        setLastExportedResult(res);
        if (res.url) {
          if (!originalEditorImageUrl) setOriginalEditorImageUrl(editorImageUrl);
          setEditorImageUrl(res.url);
        }
      } else {
        alert(res?.detail || res?.error || "Image edit failed");
      }
    } catch (err: any) {
      alert(err?.message || "Failed to process image edit");
    } finally {
      setProcessingImageEdit(false);
    }
  };

  // 1-Click AI Background Removal
  const handleAiRemoveBackground = async () => {
    if (!editorImageUrl) return;
    setProcessingBgRemoval(true);
    setBgRemovalProgress(12);

    let currentProgress = 12;
    const progressInterval = setInterval(() => {
      currentProgress = Math.min(currentProgress + Math.floor(Math.random() * 12 + 6), 92);
      setBgRemovalProgress(currentProgress);
    }, 280);

    try {
      const cleanPath = editorImageUrl.split("?")[0].split("#")[0];
      if (!originalEditorImageUrl) setOriginalEditorImageUrl(editorImageUrl);
      const res = await api.aiRemoveBackground(cleanPath, bgRemovalModel);
      if (res && res.success && res.url) {
        setBgRemovalProgress(100);
        setEditorImageUrl(res.url);
      } else {
        alert(res?.error || "Background removal failed");
      }
    } catch (e: any) {
      alert("Background removal failed: " + (e.message || e));
    } finally {
      clearInterval(progressInterval);
      setProcessingBgRemoval(false);
      setTimeout(() => setBgRemovalProgress(0), 1000);
    }
  };

  // AI Studio Relighting
  const handleAiRelight = async () => {
    if (!editorImageUrl) return;
    setProcessingRelight(true);
    try {
      const cleanPath = editorImageUrl.split("?")[0].split("#")[0];
      if (!originalEditorImageUrl) setOriginalEditorImageUrl(editorImageUrl);
      const res = await api.aiRelight(cleanPath, relightPreset, relightIntensity);
      if (res && res.success && res.url) {
        setEditorImageUrl(res.url);
      } else {
        alert(res?.error || "Relighting failed");
      }
    } catch (e: any) {
      alert("Relighting failed: " + (e.message || e));
    } finally {
      setProcessingRelight(false);
    }
  };

  // AI Face Restoration
  const handleAiFaceRestore = async () => {
    if (!editorImageUrl) return;
    setProcessingFaceRestore(true);
    try {
      const cleanPath = editorImageUrl.split("?")[0].split("#")[0];
      if (!originalEditorImageUrl) setOriginalEditorImageUrl(editorImageUrl);
      const res = await api.aiFaceRestore(cleanPath);
      if (res && res.success && res.url) {
        setEditorImageUrl(res.url);
      } else {
        alert(res?.error || "Face restoration failed");
      }
    } catch (e: any) {
      alert("Face restoration failed: " + (e.message || e));
    } finally {
      setProcessingFaceRestore(false);
    }
  };

  // AI Expand (Outpaint)
  const handleAiOutpaint = async () => {
    if (!editorImageUrl) return;
    setProcessingOutpaint(true);
    try {
      const cleanPath = editorImageUrl.split("?")[0].split("#")[0];
      if (!originalEditorImageUrl) setOriginalEditorImageUrl(editorImageUrl);
      const res = await api.aiOutpaint(cleanPath, outpaintAspect);
      if (res && res.success && res.url) {
        setEditorImageUrl(res.url);
      } else {
        alert(res?.error || "Outpaint expansion failed");
      }
    } catch (e: any) {
      alert("Outpaint failed: " + (e.message || e));
    } finally {
      setProcessingOutpaint(false);
    }
  };

  // Open Vault Picker Modal
  const openVaultPicker = async (target: "reference" | "editor" = "reference") => {
    setVaultPickerTarget(target);
    setVaultOpen(true);
    setLoadingVault(true);
    try {
      const data = await api.getVaultImages();
      setVaultImages(data.files || []);
    } catch (e: any) {
      console.error(e);
    }
    setLoadingVault(false);
  };

  // Direct blob download helper (bypasses cross-origin restrictions on <a download>)
  const handleDirectDownload = async (mediaUrl: string, targetFilename?: string) => {
    if (!mediaUrl) return;
    setDownloadingMaster(true);
    try {
      const fullUrl = getMediaUrl(mediaUrl);
      const res = await fetch(fullUrl);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      const cleanFilename = targetFilename || mediaUrl.split("/").pop() || `omnistudio_${Date.now()}.png`;
      a.download = cleanFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
    } catch (e) {
      console.warn("Direct blob download failed, opening in tab as fallback:", e);
      window.open(getMediaUrl(mediaUrl), "_blank");
    } finally {
      setDownloadingMaster(false);
    }
  };

  // Copy prompt helper with fallback for non-secure/mobile/iframe
  const handleCopyPrompt = async () => {
    const textToCopy = (currentDisplayImage as any)?.prompt || prompt;
    if (!textToCopy) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = textToCopy;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      try {
        const textArea = document.createElement("textarea");
        textArea.value = textToCopy;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 2000);
      } catch (err) {
        console.error("Failed to copy:", err);
      }
    }
  };

  // Filtered models for search in popover
  const filteredModels = availableModels.filter((m) => {
    if (!modelSearchQuery.trim()) return true;
    const q = modelSearchQuery.toLowerCase();
    return (
      m.label.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q) ||
      (m.category && m.category.toLowerCase().includes(q))
    );
  });

  // Current display image from result
  const displayImages: Array<{ url: string; filename: string; metadata?: any; local_path?: string }> =
    result?.images && result.images.length > 0
      ? result.images
      : result?.url
      ? [{ url: result.url, filename: result.filename || "output.png", metadata: result.metadata, local_path: result.local_path }]
      : [];

  const currentDisplayImage = displayImages[selectedImageIndex] || displayImages[0];

  // Sync or fetch metadata for currentDisplayImage
  useEffect(() => {
    if (currentDisplayImage?.metadata && Object.keys(currentDisplayImage.metadata).length > 0) {
      setInspectedMetadata(currentDisplayImage.metadata);
    } else if (currentDisplayImage?.url) {
      let cancelled = false;
      setLoadingMetadataInspect(true);
      api.inspectMetadata({ url: currentDisplayImage.url, path: currentDisplayImage.local_path })
        .then((res) => {
          if (!cancelled && res && res.success) {
            setInspectedMetadata(res);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingMetadataInspect(false);
        });
      return () => {
        cancelled = true;
      };
    } else {
      setInspectedMetadata(null);
    }
  }, [currentDisplayImage?.url, currentDisplayImage?.filename, currentDisplayImage?.metadata]);

  const handleCleanCurrentDisplayImage = async () => {
    if (!currentDisplayImage?.url) return;
    setCleaningMetadata(true);
    setCleanMetadataSuccessMessage(null);
    try {
      const res = await api.cleanMetadata({
        url: currentDisplayImage.url,
        path: currentDisplayImage.local_path,
        stealth_mode: metadataStealthMode,
        quality: 98,
      });
      if (res && res.success) {
        setCleanMetadataSuccessMessage(`Successfully stripped all metadata & SynthID (${res.saved_percent}% size reduction)!`);
        setInspectedMetadata(res.after_metadata);
        // Replace currentDisplayImage in result with the sanitized version
        setResult((prev: any) => {
          if (!prev) return prev;
          const updated = { ...prev };
          if (updated.images && updated.images.length > 0) {
            const nextImgs = [...updated.images];
            if (nextImgs[selectedImageIndex]) {
              nextImgs[selectedImageIndex] = {
                ...nextImgs[selectedImageIndex],
                url: res.url,
                filename: res.output_filename,
                local_path: res.local_path,
                metadata: res.after_metadata,
              };
            }
            updated.images = nextImgs;
          }
          if (updated.url === currentDisplayImage.url || !updated.images) {
            updated.url = res.url;
            updated.filename = res.output_filename;
            updated.local_path = res.local_path;
            updated.metadata = res.after_metadata;
          }
          return updated;
        });
        setTimeout(() => setCleanMetadataSuccessMessage(null), 5000);
      } else {
        alert(res?.error || "Failed to strip metadata.");
      }
    } catch (err: any) {
      alert("Error cleaning metadata: " + (err.message || err));
    } finally {
      setCleaningMetadata(false);
    }
  };

  // Actual Spend Calculation (Dynamic based on model, resolution, quality, and batch count)
  const activeBatchCount = studioMode === "text_to_image" ? imageCount : batchSize;
  const baseUnitCost = MODEL_PRICES[model] ?? 0.040;
  // 4K resolution and Ultra/HD quality double the GPU diffusion passes
  const isHighRes = resolution === "4k" || quality === "ultra" || quality === "hd";
  const resolutionMultiplier = isHighRes ? 2.0 : resolution === "2k" ? 1.5 : 1.0;
  const currentUnitCost = baseUnitCost * resolutionMultiplier;
  const currentTotalSpendUsd = currentUnitCost * activeBatchCount;
  const currentTotalSpendInr = Math.round(currentTotalSpendUsd * 83.5 * 100) / 100;

  // Dynamic Aspect Ratio classes for the preview canvas
  const getAspectRatioClass = (ratio: string) => {
    switch (ratio) {
      case "16:9": return "aspect-[16/9] max-h-[500px]";
      case "9:16": return "aspect-[9/16] max-h-[540px]";
      case "1:1": return "aspect-square max-h-[460px]";
      case "4:3": return "aspect-[4/3] max-h-[480px]";
      case "3:4": return "aspect-[3/4] max-h-[520px]";
      case "21:9": return "aspect-[21/9] max-h-[400px]";
      default: return "aspect-auto max-h-[520px]";
    }
  };

  const getAspectRatioLabel = (ratio: string) => {
    switch (ratio) {
      case "16:9": return "1920 × 1080 (16:9 Cinema)";
      case "9:16": return "1080 × 1920 (9:16 Shorts/Reels)";
      case "1:1": return "1080 × 1080 (1:1 Square Feed)";
      case "4:3": return "1440 × 1080 (4:3 Classic Photo)";
      case "3:4": return "1080 × 1440 (3:4 Editorial Portrait)";
      case "21:9": return "2560 × 1080 (21:9 Ultra-Wide)";
      default: return "Original Native Aspect";
    }
  };

  const computeLiveFilterStyle = () => {
    const parts: string[] = [];
    const b = Math.max(10, Math.min(220, 100 + editorBrightness + editorLightness));
    parts.push(`brightness(${b}%)`);

    let c = 100 + editorContrast;
    if (editorCurvePreset === "s_curve") c += 18;
    else if (editorCurvePreset === "high_contrast") c += 35;
    else if (editorCurvePreset === "matte") c -= 12;
    parts.push(`contrast(${Math.max(10, Math.min(250, c))}%)`);

    let s = Math.max(0, Math.min(250, 100 + Math.round(editorSaturation * 1.8)));
    if (editorCurvePreset === "s_curve") s += 8;
    else if (editorCurvePreset === "matte") s -= 10;
    parts.push(`saturate(${s}%)`);

    // Unified Hue + Tint + Cool Temperature angle to prevent conflicting rotations
    const combinedHue = editorHue + Math.round(editorTint * 0.35) + (editorTemperature < 0 ? Math.round(editorTemperature * 0.25) : 0);
    if (combinedHue !== 0) {
      parts.push(`hue-rotate(${combinedHue}deg)`);
    }

    if (editorTemperature > 0) {
      parts.push(`sepia(${Math.min(60, Math.round(editorTemperature * 0.35))}%)`);
    }

    if (editorFilter === "noir" || editorFilter === "black_white") {
      parts.push("grayscale(100%) contrast(125%)");
    } else if (editorFilter === "sepia") {
      parts.push("sepia(80%) contrast(95%)");
    } else if (editorFilter === "cyberpunk") {
      parts.push("hue-rotate(275deg) saturate(160%) contrast(115%)");
    } else if (editorFilter === "cinematic") {
      parts.push("contrast(115%) saturate(120%)");
    } else if (editorFilter === "golden_hour") {
      parts.push("sepia(30%) saturate(125%) contrast(108%)");
    } else if (editorFilter === "vintage") {
      parts.push("sepia(40%) saturate(85%) contrast(98%)");
    } else if (editorFilter === "editorial") {
      parts.push("contrast(118%) saturate(105%)");
    } else if (editorFilter === "vibrant") {
      parts.push("saturate(140%) contrast(108%)");
    } else if (editorFilter === "pastel") {
      parts.push("contrast(92%) brightness(106%) saturate(108%)");
    }

    return parts.join(" ");
  };

  return (
    <div className={cn(
      "relative min-h-[calc(100vh-5rem)] flex flex-col font-jakarta bg-[#fafafa] dark:bg-[#06060a]",
      isShiftedLeft ? "pb-28 justify-start" : "pb-72 justify-between"
    )}>
      {/* Top Bar: Studio Mode Tabs & Guide Trigger (Always Sticky across all studio modes) */}
      <div className={cn(
        "sticky z-30 bg-[#fafafa]/95 dark:bg-[#06060a]/95 backdrop-blur-md shadow-xs border-b border-black/[0.08] dark:border-white/[0.08] transition-all",
        isInsideStudio ? "top-0" : "top-14 sm:top-16"
      )}>
        {/* Row 1: Studio Mode Tabs & Action Buttons */}
        <div className="flex items-center justify-between gap-3 sm:gap-4 py-1.5 sm:py-2 px-3 sm:px-4 w-full overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 bg-white dark:bg-[#0d0d14] p-1 rounded-xl border border-black/[0.08] dark:border-white/[0.08] shrink-0">
              <button
                type="button"
                onClick={() => setStudioMode("text_to_image")}
                className={cn(
                  "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap shrink-0",
                  studioMode === "text_to_image"
                    ? "bg-emerald-500 text-white font-bold shadow-sm border border-emerald-600"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-white/[0.04] border border-transparent"
                )}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Text to Image</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudioMode("image_variations");
                  if (result?.images?.[0]?.url && !refImageUrl) {
                    setRefImageUrl(result.images[0].url);
                  }
                }}
                className={cn(
                  "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap shrink-0",
                  studioMode === "image_variations"
                    ? "bg-emerald-500 text-white font-bold shadow-sm border border-emerald-600"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-white/[0.04] border border-transparent"
                )}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400 dark:text-amber-300" />
                <span>Image Variations</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudioMode("image_editor");
                  setPromptDockCollapsed(true);
                }}
                className={cn(
                  "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer whitespace-nowrap shrink-0",
                  studioMode === "image_editor"
                    ? "bg-emerald-500 text-white font-bold shadow-sm border border-emerald-600 ring-2 ring-emerald-500/25"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-white/[0.04] border border-transparent"
                )}
              >
                <Settings className="w-3.5 h-3.5 text-white shrink-0" />
                <span>Image Editor</span>
                <span className={cn(
                  "text-[9px] px-1.5 py-0.5 rounded-md font-bold tracking-wider uppercase transition-all",
                  studioMode === "image_editor"
                    ? "bg-white text-emerald-700 font-extrabold shadow-2xs border border-white/40"
                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                )}>
                  STUDIO
                </span>
              </button>
            </div>

            {/* Active Model Badge right beside mode tabs */}
            <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-zinc-700 dark:text-zinc-300 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#0d0d14] border border-black/[0.08] dark:border-white/[0.08] shrink-0 shadow-2xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="font-bold">{activeModel.label}</span>
            </div>

            {/* Prominent Always-Visible Agentic Top-Bar Button (Hidden in Image Editor mode) */}
            {studioMode !== "image_editor" && (
              <button
                type="button"
                onClick={() => {
                  if (!prompt.trim()) return;
                  if (agenticPlan) {
                    setShowAgenticDrawer(true);
                  } else {
                    handlePlanAgenticPoses();
                  }
                }}
                disabled={!prompt.trim() || isPlanningAgentic || isGeneratingAgentic}
                className={cn(
                  "flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-heading font-bold text-white transition-all whitespace-nowrap shrink-0 shadow-sm",
                  !prompt.trim()
                    ? "opacity-40 cursor-not-allowed bg-zinc-800 text-zinc-400 border border-white/10"
                    : "agentic-moving-border cursor-pointer active:scale-95"
                )}
                title={!prompt.trim() ? "Enter a prompt first to use Agentic mode" : "Agentic Multi-Pose Studio"}
              >
                <span>
                  {isPlanningAgentic
                    ? "Planning..."
                    : isGeneratingAgentic
                    ? "Rendering..."
                    : "Agentic"}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Quick Image Upload Button */}
            <input
              ref={quickUploadInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleEditorImageUpload(f);
                e.target.value = "";
              }}
              disabled={uploadingEditorImage}
            />
            <button
              type="button"
              onClick={() => quickUploadInputRef.current?.click()}
              disabled={uploadingEditorImage}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0d0d14] text-xs font-mono text-zinc-700 dark:text-zinc-300 hover:text-black dark:hover:text-white hover:border-emerald-500/40 transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
            >
              {uploadingEditorImage ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                  <span>Uploading {editorUploadProgress}%</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Upload Image</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => openVaultPicker("editor")}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0d0d14] text-xs font-mono text-zinc-700 dark:text-zinc-300 hover:text-black dark:hover:text-white hover:border-sky-500/40 transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
              title="Pick from Vault"
            >
              <FolderArchive className="w-3.5 h-3.5 text-sky-500" />
              <span>From Vault</span>
            </button>
            <button
              type="button"
              onClick={() => setReferenceDrawerOpen((prev) => !prev)}
              className={cn(
                "flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-mono transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-xs",
                referenceDrawerOpen || refImages.length > 0
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 font-bold"
                  : "bg-white dark:bg-[#0d0d14] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:text-black dark:hover:text-white"
              )}
            >
              <ImagePlus className="w-3.5 h-3.5 text-emerald-500" />
              <span>References {refImages.length > 0 ? `(${refImages.length})` : ""}</span>
            </button>
            <button
              type="button"
              onClick={() => setHowItWorksOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#0d0d14] border border-black/[0.08] dark:border-white/[0.08] text-xs font-mono text-zinc-700 dark:text-zinc-300 hover:text-black dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-500" />
              <span>Studio Guide</span>
            </button>
          </div>
        </div>

        {/* Row 2: Precision Image Studio header REMOVED to maximize canvas vertical space.
           Upload New & Pick from Vault are already in the top row action buttons. */}
        {/* Hidden file input for editor image uploads (ref used by Upload buttons & drag-drop) */}
        <input
          ref={editorFileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleEditorImageUpload(f);
            e.target.value = "";
          }}
          disabled={uploadingEditorImage}
        />
      </div>

      {/* Center Canvas Viewport */}
      <div className={cn(
        "flex-1 flex flex-col w-full transition-all",
        isShiftedLeft
          ? "justify-start pt-1 sm:pt-2 px-2 sm:px-6 max-w-[1850px] mx-auto items-stretch"
          : "justify-center items-center py-6 px-2 max-w-6xl mx-auto"
      )}>
        {/* State A: In-Flight Progress Bar */}
        {(loading || loadingVariations) && (
          <div className="w-full max-w-2xl py-12 space-y-6 animate-in fade-in duration-200">
            <LiveProgressBar
              progress={progress}
              stageTitle={stageTitle}
              statusMessage={statusMessage}
              elapsedSeconds={elapsedSeconds}
              logs={telemetryLogs}
              isActive={loading || loadingVariations}
              showTerminal={true}
            />
          </div>
        )}

        {/* State B: Result Ready (Single or Multi-Variation Canvas) */}
        {!loading && !loadingVariations && result && result.success && studioMode === "text_to_image" && (
          <div className="w-full space-y-4 animate-in fade-in duration-200">
            {/* Batch Variations Selector Strip */}
            {displayImages.length > 1 && (
              <div className="flex items-center justify-between p-3 rounded-2xl bg-white/90 dark:bg-[#111118]/90 backdrop-blur-xl border border-black/[0.08] dark:border-white/[0.08] shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-zinc-500 uppercase tracking-wider font-semibold">
                    Batch Variations ({displayImages.length})
                  </span>
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-hide py-1">
                  {displayImages.map((img, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedImageIndex(idx)}
                      className={cn(
                        "relative rounded-xl overflow-hidden aspect-square w-16 h-16 border-2 transition-all cursor-pointer shrink-0 shadow-sm",
                        selectedImageIndex === idx
                          ? "border-sky-500 ring-2 ring-sky-500/20 scale-105"
                          : "border-black/[0.08] dark:border-white/[0.08] opacity-70 hover:opacity-100 hover:border-sky-400/50"
                      )}
                    >
                      <img src={getMediaUrl(img.url, 256)} alt={`Variation ${idx + 1}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      <span className="absolute bottom-0.5 right-1 text-[8px] font-mono bg-black/80 text-white px-1 rounded">
                        #{idx + 1}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Primary High-Resolution Result Canvas */}
            <div className="relative rounded-3xl overflow-hidden border border-black/[0.08] dark:border-white/[0.08] bg-zinc-950 shadow-2xl flex items-center justify-center group min-h-[420px] max-h-[750px]">
              {/* Image with Fade-in and Smooth Aspect Ratio Rendering */}
              <div className="relative w-full h-full flex items-center justify-center p-2 sm:p-4">
                <img
                  src={getMediaUrl(currentDisplayImage.url)}
                  alt={prompt || "Master Generated Image"}
                  decoding="async"
                  onLoad={() => setImageLoaded(true)}
                  className={cn(
                    "max-h-[700px] w-auto max-w-full object-contain rounded-2xl transition-all duration-500 shadow-2xl",
                    imageLoaded ? "opacity-100 scale-100" : "opacity-0 scale-98"
                  )}
                />

                {/* Floating Top Left Model Badge */}
                <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
                  <span className="text-[10px] font-mono px-3 py-1 rounded-full bg-black/80 text-white border border-white/10 backdrop-blur-md font-semibold flex items-center gap-1.5 shadow-sm">
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    <span>{activeModel.label}</span>
                    <span className="opacity-60">•</span>
                    <span>{resolution.toUpperCase()}</span>
                    {displayImages.length > 1 && (
                      <>
                        <span className="opacity-60">•</span>
                        <span>Var {selectedImageIndex + 1}/{displayImages.length}</span>
                      </>
                    )}
                  </span>
                  {result.simulated && (
                    <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-sky-50 dark:bg-sky-500/20 text-sky-600 dark:text-sky-300 border border-sky-200 dark:border-sky-500/30">
                      SIMULATED
                    </span>
                  )}
                  {inspectedMetadata && (
                    <button
                      type="button"
                      onClick={() => setShowMetadataInspector((p) => !p)}
                      className={cn(
                        "text-[9px] font-mono px-2.5 py-1 rounded-full border backdrop-blur-md font-semibold flex items-center gap-1 shadow-sm cursor-pointer hover:opacity-90 transition",
                        inspectedMetadata.has_ai_metadata
                          ? "bg-amber-950/80 text-amber-300 border-amber-500/40"
                          : "bg-emerald-950/80 text-emerald-300 border-emerald-500/40"
                      )}
                      title="Inspect / Strip AI Provenance & Metadata"
                    >
                      {inspectedMetadata.has_ai_metadata ? (
                        <>
                          <ShieldAlert className="w-3 h-3 text-amber-400" />
                          <span>AI Metadata</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3 h-3 text-emerald-400" />
                          <span>Clean</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Floating Top Right Zoom Trigger */}
                <div className="absolute top-4 right-4 z-20">
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="p-2 rounded-full bg-white/90 dark:bg-black/70 hover:bg-white dark:hover:bg-black text-zinc-800 dark:text-white border border-black/[0.08] dark:border-white/[0.15] backdrop-blur-md transition-colors cursor-pointer shadow-sm "
                    title="Fullscreen Zoom"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>

                {/* Floating Actions on Canvas Bottom (Edit Image, Copy Prompt, Download Master) */}
                <div className="absolute bottom-4 left-4 right-4 z-20 flex flex-wrap items-center justify-end gap-2 opacity-95 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => {
                      setEditorImageUrl(currentDisplayImage.url);
                      setOriginalEditorImageUrl(currentDisplayImage.url);
                      setStudioMode("image_editor");
                      setPromptDockCollapsed(true);
                      window.dispatchEvent(new CustomEvent("omnistudio:collapse-sidebar"));
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/90 dark:bg-black/80 hover:bg-white dark:hover:bg-black text-zinc-800 dark:text-white text-xs font-mono border border-black/[0.08] dark:border-white/[0.2] backdrop-blur-md cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0 "
                    title="Open in Precision Image Editor"
                  >
                    <Sliders className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Edit Image</span>
                  </button>

                  {/* Animate Action: Video Studio & All-In-One Studio Routing */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setAnimateMenuOpen((p) => !p)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-gradient-to-r from-sky-600 via-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs font-heading font-bold shadow-md shadow-sky-500/25 cursor-pointer transition-all whitespace-nowrap shrink-0"
                      title="Animate Image: Video Studio or All-In-One Pipeline"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Animate</span>
                      <ChevronUp className={cn("w-3 h-3 transition-transform", animateMenuOpen && "rotate-180")} />
                    </button>

                    {animateMenuOpen && (
                      <div className="absolute bottom-full right-0 mb-2 w-64 rounded-2xl bg-white dark:bg-[#111118] border border-black/[0.1] dark:border-white/[0.1] shadow-2xl p-2 z-50 space-y-1 animate-slide-up">
                        <div className="text-[10px] font-mono text-zinc-400 px-2 py-1 uppercase tracking-wider font-bold">
                          Motion Synthesis & Pipeline
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAnimateMenuOpen(false);
                            router.push(`/video?first_frame=${encodeURIComponent(currentDisplayImage.url)}&motion=zoom_in`);
                          }}
                          className="w-full flex items-start gap-2.5 p-2.5 rounded-xl text-left hover:bg-sky-50 dark:hover:bg-sky-500/10 transition-colors cursor-pointer group"
                        >
                          <div className="w-8 h-8 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
                            <Film className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="text-xs font-bold font-heading text-zinc-900 dark:text-white block group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                              Animate in Video Studio
                            </span>
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-tight block">
                              Synthesize camera dolly, orbit & cinematic audio
                            </span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAnimateMenuOpen(false);
                            router.push(`/pipeline?input_image=${encodeURIComponent(currentDisplayImage.url)}`);
                          }}
                          className="w-full flex items-start gap-2.5 p-2.5 rounded-xl text-left hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors cursor-pointer group"
                        >
                          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                            <Sparkles className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="text-xs font-bold font-heading text-zinc-900 dark:text-white block group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                              All-In-One Studio Pipeline
                            </span>
                            <span className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-tight block">
                              Generate multi-scene storyboard & full video
                            </span>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Clean AI Metadata Button */}
                  <button
                    type="button"
                    onClick={() => setShowMetadataInspector((p) => !p)}
                    className={cn(
                      "flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-mono border backdrop-blur-md cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0 ",
                      showMetadataInspector
                        ? "bg-emerald-600 text-white border-emerald-500 shadow-emerald-500/20"
                        : "bg-white/90 dark:bg-black/80 hover:bg-white dark:hover:bg-black text-zinc-800 dark:text-white border-black/[0.08] dark:border-white/[0.2]"
                    )}
                    title="Inspect and Clean AI Metadata & C2PA Provenance"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>AI Metadata</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSocialMediaUrl(currentDisplayImage.url);
                      setSocialModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/90 dark:bg-black/80 hover:bg-white dark:hover:bg-black text-zinc-800 dark:text-white text-xs font-mono border border-black/[0.08] dark:border-white/[0.2] backdrop-blur-md cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0 "
                    title="1-Click Multi-Platform Social Media Repurposer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Socials</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/90 dark:bg-black/80 hover:bg-white dark:hover:bg-black text-zinc-800 dark:text-white text-xs font-mono border border-black/[0.08] dark:border-white/[0.2] backdrop-blur-md cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0 "
                    title="Copy Prompt"
                  >
                    {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPrompt ? "Copied" : "Prompt"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDirectDownload(currentDisplayImage.url, currentDisplayImage.filename)}
                    disabled={downloadingMaster}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-heading font-bold shadow-md shadow-emerald-500/25 cursor-pointer transition-all active:scale-95 whitespace-nowrap shrink-0 disabled:opacity-60"
                    title="Direct Download Master Image"
                  >
                    {downloadingMaster ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{downloadingMaster ? "Downloading..." : "Download Master"}</span>
                  </button>
                </div>
              </div>

              {/* Lightbox Modal (Fullscreen 4K Inspector) */}
              {lightboxOpen && (
                <div
                  className="fixed inset-0 z-[100000] bg-white/95 dark:bg-black/95 backdrop-blur-2xl flex items-center justify-center p-4 animate-in fade-in duration-200"
                  onClick={() => setLightboxOpen(false)}
                >
                  <div className="relative max-w-7xl max-h-[95vh] flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(false)}
                      className="absolute -top-12 right-0 p-2 rounded-full bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:hover:bg-white/20 text-zinc-800 dark:text-white transition-colors cursor-pointer"
                    >
                      <X className="w-6 h-6" />
                    </button>

                    <img
                      src={getMediaUrl(currentDisplayImage.url)}
                      alt="Master Preview"
                      className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl border border-black/10 dark:border-white/10"
                      onClick={(e) => e.stopPropagation()}
                    />

                    <div className="mt-3 flex items-center gap-4 text-xs font-mono text-zinc-600 dark:text-zinc-300">
                      <span>{activeModel.label} • {resolution.toUpperCase()}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDirectDownload(currentDisplayImage.url, currentDisplayImage.filename);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white font-bold hover:bg-emerald-500 transition-colors cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* AI Metadata & Provenance Inspector Panel */}
            {showMetadataInspector && (
              <div className="w-full mt-4 p-5 rounded-2xl bg-white dark:bg-[#0e0e16] border border-black/[0.08] dark:border-white/[0.1] shadow-xl space-y-4 animate-in fade-in duration-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-900 dark:text-white flex items-center gap-2">
                        <span>AI Metadata & Provenance Inspector (Python Engine)</span>
                        {inspectedMetadata?.detected_generator && (
                          <span className="text-[10px] px-2 py-0.2 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20">
                            {inspectedMetadata.detected_generator}
                          </span>
                        )}
                      </h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Deep binary and EXIF scan of generated frame • 100% Lossless stripping
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={metadataStealthMode}
                        onChange={(e) => setMetadataStealthMode(e.target.checked)}
                        className="w-3.5 h-3.5 accent-emerald-500 rounded"
                      />
                      <span>Stealth Mode</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleCleanCurrentDisplayImage}
                      disabled={cleaningMetadata}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-700 text-white text-xs font-mono font-bold transition shadow-sm cursor-pointer"
                    >
                      {cleaningMetadata ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Stripping...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Strip Metadata (Lossless)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {cleanMetadataSuccessMessage && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-mono flex items-center gap-2 animate-in fade-in">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span>{cleanMetadataSuccessMessage}</span>
                  </div>
                )}

                {loadingMetadataInspect ? (
                  <div className="py-6 text-center text-xs font-mono text-zinc-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                    <span>Analyzing image binary headers with Python...</span>
                  </div>
                ) : inspectedMetadata ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.06] space-y-1">
                      <span className="text-[10px] text-zinc-400 uppercase">C2PA Manifest</span>
                      <div className={cn("font-bold", inspectedMetadata.c2pa_detected ? "text-rose-400" : "text-emerald-400")}>
                        {inspectedMetadata.c2pa_detected ? "DETECTED & ACTIVE" : "CLEAN (NONE)"}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.06] space-y-1">
                      <span className="text-[10px] text-zinc-400 uppercase">SynthID Watermark</span>
                      <div className={cn("font-bold", inspectedMetadata.synthid_detected ? "text-amber-400" : "text-emerald-400")}>
                        {inspectedMetadata.synthid_detected ? "DETECTED" : "CLEAN (NONE)"}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.06] space-y-1">
                      <span className="text-[10px] text-zinc-400 uppercase">Dimensions & Mode</span>
                      <div className="font-bold text-zinc-800 dark:text-zinc-200">
                        {inspectedMetadata.width} × {inspectedMetadata.height} ({inspectedMetadata.mode || "sRGB"})
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.06] space-y-1">
                      <span className="text-[10px] text-zinc-400 uppercase">File Size & Format</span>
                      <div className="font-bold text-zinc-800 dark:text-zinc-200">
                        {inspectedMetadata.file_size_formatted || `${Math.round((inspectedMetadata.file_size_bytes || 0) / 1024)} KB`} ({inspectedMetadata.format || "PNG"})
                      </div>
                    </div>

                    {/* Embedded Prompt */}
                    {inspectedMetadata.embedded_prompt && (
                      <div className="md:col-span-2 lg:col-span-4 p-3 rounded-xl bg-zinc-50 dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.06] space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-zinc-400 uppercase">
                          <span>Embedded Generation Prompt</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(inspectedMetadata.embedded_prompt);
                              alert("Embedded prompt copied to clipboard!");
                            }}
                            className="text-emerald-500 hover:underline"
                          >
                            Copy Prompt
                          </button>
                        </div>
                        <p className="text-[11px] font-sans text-zinc-700 dark:text-zinc-300 leading-relaxed bg-black/20 p-2 rounded">
                          {inspectedMetadata.embedded_prompt}
                        </p>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}

        {/* State C: Variations Mode Output (when Variations mode has run) */}
        {!loading && !loadingVariations && variationsResult && variationsResult.success && (
          <div className="w-full space-y-4 animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.06] pb-3">
              <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest font-semibold">
                Generated {variationsResult.variations?.length || 0} Variations
              </span>
              <button
                type="button"
                onClick={() => setVariationsResult(null)}
                className="text-xs font-mono text-zinc-500 hover:text-black dark:hover:text-white flex items-center gap-1 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Dismiss</span>
              </button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {variationsResult.variations?.map((v: any, idx: number) => (
                <div key={idx} className="rounded-2xl border border-black/[0.06] dark:border-white/[0.06] bg-white dark:bg-[#0d0d14] shadow-sm overflow-hidden group relative flex flex-col justify-between hover:border-sky-500/30 transition-colors">
                  <img src={getMediaUrl(v.url, 256)} alt={v.description} loading="lazy" decoding="async" className="w-full aspect-square object-cover" />
                  <div className="p-2.5 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <p className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 line-clamp-1">{v.description}</p>
                    <div className="mt-2 flex items-center gap-1.5">
                      <a
                        href={getMediaUrl(v.url)}
                        download
                        className="flex-1 flex items-center justify-center gap-1 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-zinc-700 dark:text-zinc-300 text-[10px] font-mono font-bold transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>Save</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => router.push(`/video?first_frame=${encodeURIComponent(v.url)}&motion=zoom_in`)}
                        className="flex-1 flex items-center justify-center gap-1 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/10 dark:hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                        title="Animate this variation in Video Studio"
                      >
                        <Film className="w-3 h-3" />
                        <span>Animate</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* State D: Agentic Multi-Pose Gallery */}
        {!loading && !loadingVariations && !isGeneratingAgentic && agenticResults && agenticResults.success && (
          <div className="w-full space-y-6 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-black/[0.06] dark:border-white/[0.06] pb-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-mono tracking-widest text-sky-500 uppercase font-bold flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    AGENTIC CHARACTER CONSISTENCY GALLERY
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">•</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold">
                    {agenticResults.total_generated} POSES SYNTHESIZED
                  </span>
                </div>
                <h2 className="text-xl font-heading font-extrabold text-zinc-950 dark:text-white">
                  {agenticResults.character_name || "Locked Persona Identity"}
                </h2>
                {agenticResults.persona_anchor && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-2xl line-clamp-1 mt-0.5">
                    Anchor: {agenticResults.persona_anchor}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (agenticResults.results?.[0]?.url) {
                      setActiveCharacter({
                        id: `agentic_${Date.now()}`,
                        name: agenticResults.character_name || "Consistent Character",
                        tagline: "Agentic Multi-Pose Locked Character",
                        description: agenticResults.persona_anchor || "Character created via Agentic Multi-Pose",
                        prompt: agenticResults.persona_anchor || "Character consistency lock",
                        imageUrl: agenticResults.results[0].url,
                        isLocked: true,
                        category: "custom",
                        createdAt: new Date().toISOString()
                      });
                      alert("Character successfully locked studio-wide!");
                    }
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold transition-all shadow-xs cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Lock Character Studio-Wide</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAgenticResults(null)}
                  className="p-2 rounded-xl text-zinc-500 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                  title="Dismiss Gallery"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {agenticResults.results?.map((pose: any, idx: number) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#0e0e16] shadow-sm overflow-hidden flex flex-col justify-between hover:border-sky-500/40 transition-all group"
                >
                  <div className="relative aspect-square overflow-hidden bg-zinc-100 dark:bg-zinc-900">
                    <img
                      src={getMediaUrl(pose.url)}
                      alt={pose.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-mono font-bold backdrop-blur-xs">
                      Shot {pose.pose_id || idx + 1}
                    </div>
                    {pose.framing && (
                      <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-sky-600/80 text-white text-[10px] font-mono font-bold backdrop-blur-xs">
                        {pose.framing}
                      </div>
                    )}
                  </div>

                  <div className="p-3 space-y-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <div>
                      <h4 className="text-xs font-heading font-bold text-zinc-900 dark:text-white truncate">
                        {pose.title}
                      </h4>
                      {pose.action && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
                          {pose.action}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <a
                        href={getMediaUrl(pose.url)}
                        download
                        className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-zinc-700 dark:text-zinc-300 text-[10px] font-mono font-bold transition-colors"
                        title="Save to computer"
                      >
                        <Download className="w-3 h-3" />
                        <span>Save</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => router.push(`/video?first_frame=${encodeURIComponent(pose.url)}&motion=zoom_in`)}
                        className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                        title="Animate this pose in Video Studio"
                      >
                        <Film className="w-3 h-3" />
                        <span>Video</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push(`/pipeline?input_image=${encodeURIComponent(pose.url)}`)}
                        className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 dark:bg-sky-500/10 dark:hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-[10px] font-mono font-bold transition-colors cursor-pointer"
                        title="Build full video story in Auto Pipeline"
                      >
                        <Layers className="w-3 h-3" />
                        <span>Story</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* State Error: Display clear error feedback if image generation fails */}
        {!loading && !loadingVariations && result && !result.success && (
          <div className="w-full max-w-lg my-12 p-6 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-center space-y-4 animate-in fade-in duration-200">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-mono font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">Generation Failed</h3>
              <p className="text-xs text-rose-600/80 dark:text-zinc-300 font-mono leading-relaxed max-w-md mx-auto">
                {result.error || "An error occurred during image generation."}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setResult(null)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-mono border border-black/[0.08] dark:border-zinc-800 transition-colors cursor-pointer"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={generate}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold transition-colors shadow-sm cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        )}

        {/* State Variations Error: Display clear variations error feedback */}
        {!loading && !loadingVariations && variationsResult && !variationsResult.success && (
          <div className="w-full max-w-lg my-12 p-6 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-center space-y-4 animate-in fade-in duration-200">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-mono font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">Variations Failed</h3>
              <p className="text-xs text-rose-600/80 dark:text-zinc-300 font-mono leading-relaxed max-w-md mx-auto">
                {variationsResult.error || "An error occurred during variations generation."}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setVariationsResult(null)}
                className="px-4 py-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-mono border border-black/[0.08] dark:border-zinc-800 transition-colors cursor-pointer"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={generateBulkVariations}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold transition-colors shadow-sm cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        )}

        {/* State E: Image Precision Editor & Color Lab */}
        {studioMode === "image_editor" && (
          <div className="w-full max-w-[1650px] mx-auto space-y-6 animate-in fade-in duration-200">
            {editorImageUrl ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Image Live Viewport & Canvas */}
                <div className="lg:col-span-7 xl:col-span-8 space-y-4">
                  {/* Canvas Controls Toolbar: Status / File info + Social Repurpose */}
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/10 text-xs font-mono text-zinc-600 dark:text-zinc-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span className="font-semibold">Active Canvas</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSocialMediaUrl(editorImageUrl);
                        setSocialModalOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-xl text-xs font-mono font-medium bg-white/90 dark:bg-black/80 hover:bg-white dark:hover:bg-black text-zinc-800 dark:text-white border border-black/[0.08] dark:border-white/[0.2] backdrop-blur-md transition-all flex items-center gap-1.5 cursor-pointer shadow-sm "
                      title="1-Click Multi-Platform Social Media Repurposer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Social Repurpose</span>
                    </button>
                  </div>

                  {/* Stable Fixed-Size Viewport Canvas Box (Box never jumps/resizes when aspect ratio changes) */}
                  <div className="flex justify-center items-center w-full h-[56vh] sm:h-[62vh] max-h-[600px] rounded-2xl bg-zinc-950/90 dark:bg-[#07070b] border border-black/[0.12] dark:border-white/[0.1] relative p-3 sm:p-4 overflow-hidden shadow-2xl">
                    {/* Inner Aspect-Ratio Matched Framing Wrapper */}
                    <div
                      className={cn(
                        "relative flex items-center justify-center max-w-full max-h-full transition-all duration-300 rounded-xl overflow-hidden shadow-lg border border-white/10 bg-black/40",
                        editorCropRatio === "original"
                          ? "h-full w-auto"
                          : cn("h-full", getAspectRatioClass(editorCropRatio))
                      )}
                    >
                      <img
                        src={getMediaUrl(editorImageUrl)}
                        alt="Editor Preview"
                        style={{
                          filter: computeLiveFilterStyle(),
                        }}
                        className={cn(
                          "block transition-all duration-150 select-none",
                          editorCropRatio !== "original"
                            ? "w-full h-full object-cover"
                            : "max-h-full max-w-full w-auto h-auto object-contain"
                        )}
                      />

                      {/* Live Text Overlay on Canvas */}
                      {editorTextOverlay.trim() && (
                        <div
                          className={cn(
                            "absolute left-0 right-0 px-4 text-center font-bold tracking-wide pointer-events-none select-none",
                            editorTextPosition === "top" && "top-4",
                            editorTextPosition === "center" && "top-1/2 -translate-y-1/2",
                            editorTextPosition === "bottom" && "bottom-4"
                          )}
                          style={{
                            color: editorTextColor,
                            fontSize: `${Math.max(12, Math.min(48, editorTextSize))}px`,
                            textShadow: "0 2px 4px rgba(0,0,0,0.9), 0 0 12px rgba(0,0,0,0.8)",
                          }}
                        >
                          {editorTextOverlay}
                        </div>
                      )}

                      {/* Live Status Overlay Badge */}
                      <div className="absolute top-2.5 left-2.5 text-[10px] font-mono px-2 py-0.5 rounded-md bg-black/75 text-white backdrop-blur-md border border-white/10 flex items-center gap-1.5 shadow-sm pointer-events-none">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>{getAspectRatioLabel(editorCropRatio)}</span>
                        {editorFilter !== "none" && <span className="opacity-75">• {editorFilter.toUpperCase()}</span>}
                        {editorCurvePreset !== "linear" && <span className="opacity-75">• {editorCurvePreset.toUpperCase()}</span>}
                      </div>
                    </div>
                  </div>

                  {/* Reformat Canvas Aspect Ratio Toolbar */}
                  <div className="p-3 rounded-2xl bg-white dark:bg-[#0d0d14] border border-black/[0.08] dark:border-white/[0.08] shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold flex items-center gap-1.5">
                        <Crop className="w-3 h-3 text-emerald-500" />
                        Reformat Canvas Aspect Ratio
                      </span>
                      <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                        {getAspectRatioLabel(editorCropRatio)}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5 text-xs font-mono">
                      {[
                        { id: "original", label: "Original" },
                        { id: "16:9", label: "16:9" },
                        { id: "9:16", label: "9:16" },
                        { id: "1:1", label: "1:1" },
                        { id: "4:3", label: "4:3" },
                        { id: "3:4", label: "3:4" },
                        { id: "21:9", label: "21:9" },
                      ].map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setEditorCropRatio(r.id)}
                          className={cn(
                            "py-1.5 rounded-xl border text-center transition-all cursor-pointer font-bold",
                            editorCropRatio === r.id
                              ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-transparent shadow-xs"
                              : "bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white"
                          )}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Action Quick Bar Under Canvas */}
                  <div className="flex items-center justify-between gap-2 pt-1 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setEditorBrightness(0);
                        setEditorContrast(0);
                        setEditorSaturation(0);
                        setEditorSharpness(0);
                        setEditorHue(0);
                        setEditorLightness(0);
                        setEditorTemperature(0);
                        setEditorTint(0);
                        setEditorCurvePreset("linear");
                        setEditorFilter("none");
                        setEditorCropRatio("original");
                        setEditorTextOverlay("");
                        setEditorResizeEnabled(false);
                      }}
                      className="text-zinc-500 hover:text-rose-500 transition-colors cursor-pointer text-[11px]"
                    >
                      Reset All Adjustments
                    </button>

                    <button
                      type="button"
                      onClick={() => router.push(`/video?image=${encodeURIComponent(editorImageUrl)}`)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 transition-all cursor-pointer font-bold shadow-xs"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Animate to Video</span>
                    </button>
                  </div>
                </div>

                {/* Editor Adjustments Sidebar (Multi-Tab Suite - Sticky with subtle scrollbar) */}
                <div className="lg:col-span-5 xl:col-span-4 bg-white dark:bg-[#0d0d14] border border-black/[0.08] dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm font-jakarta lg:sticky lg:top-20 h-auto max-h-[calc(100vh-6rem)] overflow-y-auto scroll-subtle">
                  {/* Category Tabs */}
                  <div className="flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-900 rounded-xl overflow-x-auto scroll-subtle">
                    {[
                      { id: "ai_tools", label: "AI Tools" },
                      { id: "filters", label: "Filters" },
                      { id: "hsl", label: "HSL & Color" },
                      { id: "curves", label: "Curves" },
                      { id: "text", label: "Text" },
                      { id: "resize", label: "Resize" },
                      { id: "export", label: "Export" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setEditorActiveTab(tab.id as any)}
                        className={cn(
                          "px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0",
                          editorActiveTab === tab.id
                            ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs font-bold"
                            : "text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white"
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Tab 0: AI Editing Tools (Background Removal, Relighting, Face Restore, AI Expand) */}
                  {editorActiveTab === "ai_tools" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div className="p-3 rounded-xl bg-gradient-to-r from-indigo-500/10 via-sky-500/10 to-pink-500/10 border border-indigo-500/20">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
                          <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                            Zero-Cost Neural & Vision Suite
                          </p>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                          Automated zero-cost local neural transforms & precision enhancements
                        </p>
                      </div>

                      {/* Tool 1: Background Removal */}
                      <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/50 dark:bg-white/[0.02] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-emerald-500" />
                            <div>
                              <h4 className="text-xs font-bold text-zinc-900 dark:text-white">AI Background Removal</h4>
                              <p className="text-[10px] text-zinc-500">1-Click transparent cut-out PNG</p>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            FREE
                          </span>
                        </div>

                        {/* Model Selector: U2-Net (Fast Local) vs BiRefNet SOTA */}
                        <div className="grid grid-cols-2 gap-1.5 p-1 bg-zinc-100 dark:bg-white/5 rounded-lg text-[11px]">
                          <button
                            type="button"
                            onClick={() => setBgRemovalModel("u2net")}
                            className={cn(
                              "py-1 px-2 rounded-md font-medium transition-all text-center cursor-pointer",
                              bgRemovalModel === "u2net"
                                ? "bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-xs font-bold"
                                : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                            )}
                          >
                            U2-Net (Fast 1.3s)
                          </button>
                          <button
                            type="button"
                            onClick={() => setBgRemovalModel("birefnet-general")}
                            className={cn(
                              "py-1 px-2 rounded-md font-medium transition-all text-center cursor-pointer",
                              bgRemovalModel === "birefnet-general"
                                ? "bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-xs font-bold"
                                : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                            )}
                          >
                            BiRefNet (Jewelry/SOTA)
                          </button>
                        </div>

                        {/* Animated Percentage Progress Bar during extraction */}
                        {processingBgRemoval && (
                          <div className="space-y-1.5 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                            <div className="flex items-center justify-between text-[11px] font-mono">
                              <span className="text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Segmenting Alpha Mask...</span>
                              </span>
                              <span className="font-bold text-emerald-600 dark:text-emerald-400">{bgRemovalProgress}%</span>
                            </div>
                            <div className="w-full h-1.5 bg-emerald-950/20 dark:bg-white/10 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-500 rounded-full transition-all duration-200"
                                style={{ width: `${bgRemovalProgress}%` }}
                              />
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={handleAiRemoveBackground}
                          disabled={processingBgRemoval || !editorImageUrl}
                          className="w-full py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                        >
                          {processingBgRemoval ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Extracting Alpha Mask ({bgRemovalProgress}%)...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Remove Background</span>
                            </>
                          )}
                        </button>

                        {/* Warning notice */}
                        <div className="text-[10.5px] leading-snug text-amber-600 dark:text-amber-400/90 flex items-start gap-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                          <span className="shrink-0 text-xs">⚠️</span>
                          <span><strong>Note:</strong> Ensure subject is distinct from background for optimal edge extraction. Transparent PNG will be preserved.</span>
                        </div>
                      </div>

                      {/* Tool 2: Studio Relighting */}
                      <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/50 dark:bg-white/[0.02] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Sun className="w-4 h-4 text-amber-500" />
                            <div>
                              <h4 className="text-xs font-bold text-zinc-900 dark:text-white">Studio Relighting</h4>
                              <p className="text-[10px] text-zinc-500">Directional lighting gradient & caustics</p>
                            </div>
                          </div>
                        </div>

                        {/* Presets */}
                        <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
                          {[
                            { id: "golden_hour", label: "Golden Hour" },
                            { id: "studio_softbox", label: "Studio Softbox" },
                            { id: "neon_cyberpunk", label: "Cyberpunk Neon" },
                            { id: "dramatic_chiaroscuro", label: "Chiaroscuro" },
                            { id: "warm_sunset", label: "Warm Sunset" },
                          ].map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setRelightPreset(p.id)}
                              className={cn(
                                "p-2 rounded-lg text-left transition-all cursor-pointer border",
                                relightPreset === p.id
                                  ? "bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-400 font-bold"
                                  : "bg-white dark:bg-white/[0.03] border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-300"
                              )}
                            >
                              <span className="text-[11px] block">{p.label}</span>
                            </button>
                          ))}
                        </div>

                        {/* Intensity Slider */}
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                            <span>Relight Intensity</span>
                            <span className="font-bold text-zinc-900 dark:text-white">{relightIntensity.toFixed(1)}x</span>
                          </div>
                          <input
                            type="range"
                            min="0.2"
                            max="1.8"
                            step="0.1"
                            value={relightIntensity}
                            onChange={(e) => setRelightIntensity(Number(e.target.value))}
                            className="w-full accent-amber-500 cursor-pointer"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={handleAiRelight}
                          disabled={processingRelight || !editorImageUrl}
                          className="w-full py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                        >
                          {processingRelight ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Relighting Scene...</span>
                            </>
                          ) : (
                            <>
                              <Sun className="w-3.5 h-3.5" />
                              <span>Apply Studio Relight</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Tool 3: Face Restoration */}
                      <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/50 dark:bg-white/[0.02] space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Wand2 className="w-4 h-4 text-sky-500" />
                            <div>
                              <h4 className="text-xs font-bold text-zinc-900 dark:text-white">Face & Texture Restoration</h4>
                              <p className="text-[10px] text-zinc-500">Sharpen micro-textures and facial features</p>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleAiFaceRestore}
                          disabled={processingFaceRestore || !editorImageUrl}
                          className="w-full py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                        >
                          {processingFaceRestore ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Restoring Textures...</span>
                            </>
                          ) : (
                            <>
                              <Wand2 className="w-3.5 h-3.5" />
                              <span>Restore Face Details</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Tool 4: AI Expand (Outpaint) */}
                      <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/50 dark:bg-white/[0.02] space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Maximize2 className="w-4 h-4 text-blue-500" />
                            <div>
                              <h4 className="text-xs font-bold text-zinc-900 dark:text-white">AI Expand (Outpainting)</h4>
                              <p className="text-[10px] text-zinc-500">Expand canvas to widescreen or portrait</p>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-1 text-xs font-mono">
                          {["16:9", "9:16", "21:9", "4:3"].map((asp) => (
                            <button
                              key={asp}
                              type="button"
                              onClick={() => setOutpaintAspect(asp)}
                              className={cn(
                                "py-1.5 rounded-lg text-center transition-all cursor-pointer border",
                                outpaintAspect === asp
                                  ? "bg-blue-500/10 border-blue-500/40 text-blue-600 dark:text-blue-400 font-bold"
                                  : "bg-white dark:bg-white/[0.03] border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-300"
                              )}
                            >
                              {asp}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={handleAiOutpaint}
                          disabled={processingOutpaint || !editorImageUrl}
                          className="w-full py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                        >
                          {processingOutpaint ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Expanding Canvas...</span>
                            </>
                          ) : (
                            <>
                              <Maximize2 className="w-3.5 h-3.5" />
                              <span>Expand Canvas ({outpaintAspect})</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Tab 1: Preset Filters & Core Adjustments */}
                  {editorActiveTab === "filters" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div className="space-y-2">
                        <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                          Color Filter LUT Presets
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { id: "none", label: "Original" },
                            { id: "cinematic", label: "Cinematic" },
                            { id: "noir", label: "Film Noir" },
                            { id: "cyberpunk", label: "Cyberpunk" },
                            { id: "golden_hour", label: "Golden Hour" },
                            { id: "vintage", label: "Vintage 70s" },
                            { id: "editorial", label: "Editorial" },
                            { id: "vibrant", label: "Vibrant Pop" },
                            { id: "pastel", label: "Pastel Soft" },
                          ].map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setEditorFilter(f.id)}
                              className={cn(
                                "px-2 py-2 rounded-xl text-xs font-mono transition-all cursor-pointer truncate text-center",
                                editorFilter === f.id
                                  ? "bg-emerald-500 text-zinc-950 font-bold shadow-xs"
                                  : "bg-zinc-50 dark:bg-zinc-900 border border-zinc-200/60 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100"
                              )}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-3 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span>Brightness</span>
                            <span>{editorBrightness > 0 ? `+${editorBrightness}` : editorBrightness}%</span>
                          </div>
                          <input
                            type="range"
                            min="-50"
                            max="50"
                            value={editorBrightness}
                            onChange={(e) => setEditorBrightness(Number(e.target.value))}
                            className="w-full accent-emerald-500 cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span>Contrast</span>
                            <span>{editorContrast > 0 ? `+${editorContrast}` : editorContrast}%</span>
                          </div>
                          <input
                            type="range"
                            min="-50"
                            max="50"
                            value={editorContrast}
                            onChange={(e) => setEditorContrast(Number(e.target.value))}
                            className="w-full accent-emerald-500 cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span>Saturation</span>
                            <span>{editorSaturation > 0 ? `+${editorSaturation}` : editorSaturation}%</span>
                          </div>
                          <input
                            type="range"
                            min="-50"
                            max="50"
                            value={editorSaturation}
                            onChange={(e) => setEditorSaturation(Number(e.target.value))}
                            className="w-full accent-emerald-500 cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span>Sharpness Texture</span>
                            <span>{editorSharpness}%</span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={editorSharpness}
                            onChange={(e) => setEditorSharpness(Number(e.target.value))}
                            className="w-full accent-emerald-500 cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tab 2: HSL, Color Temperature & Tint */}
                  {editorActiveTab === "hsl" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-amber-400" />
                              Color Temperature
                            </span>
                            <span className="font-bold">
                              {editorTemperature > 0 ? `+${editorTemperature} (Warm)` : editorTemperature < 0 ? `${editorTemperature} (Cool)` : "Neutral 0"}
                            </span>
                          </div>
                          <input
                            type="range"
                            min="-100"
                            max="100"
                            value={editorTemperature}
                            onChange={(e) => setEditorTemperature(Number(e.target.value))}
                            className="w-full accent-amber-500 cursor-pointer"
                          />
                          <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                            <span>Cool Blue (-100)</span>
                            <span>Warm Amber (+100)</span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-sky-400" />
                              Tint (Green / Magenta)
                            </span>
                            <span className="font-bold">
                              {editorTint > 0 ? `+${editorTint} (Magenta)` : editorTint < 0 ? `${editorTint} (Green)` : "Neutral 0"}
                            </span>
                          </div>
                          <input
                            type="range"
                            min="-100"
                            max="100"
                            value={editorTint}
                            onChange={(e) => setEditorTint(Number(e.target.value))}
                            className="w-full accent-sky-500 cursor-pointer"
                          />
                          <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                            <span>Green (-100)</span>
                            <span>Magenta (+100)</span>
                          </div>
                        </div>

                        <div className="space-y-1 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span className="flex items-center gap-1.5">
                              <Palette className="w-3.5 h-3.5 text-indigo-400" />
                              Hue Wheel Angle
                            </span>
                            <span className="font-bold">{editorHue}°</span>
                          </div>
                          <input
                            type="range"
                            min="-180"
                            max="180"
                            value={editorHue}
                            onChange={(e) => setEditorHue(Number(e.target.value))}
                            className="w-full accent-indigo-500 cursor-pointer"
                          />
                          {/* Visual Rainbow Spectrum Strip */}
                          <div className="h-2 rounded-full w-full bg-gradient-to-r from-red-500 via-yellow-400 via-green-500 via-cyan-400 via-blue-500 via-sky-500 to-red-500 opacity-85" />
                        </div>

                        {/* Saturation Vibrance Slider in HSL */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-cyan-400" />
                              Saturation Vibrance
                            </span>
                            <span className="font-bold">{editorSaturation > 0 ? `+${editorSaturation}` : editorSaturation}%</span>
                          </div>
                          <input
                            type="range"
                            min="-50"
                            max="50"
                            value={editorSaturation}
                            onChange={(e) => setEditorSaturation(Number(e.target.value))}
                            className="w-full accent-cyan-500 cursor-pointer"
                          />
                          <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                            <span>Muted (-50%)</span>
                            <span>Punchy Color (+50%)</span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                            <span>Lightness Shift</span>
                            <span>{editorLightness > 0 ? `+${editorLightness}` : editorLightness}%</span>
                          </div>
                          <input
                            type="range"
                            min="-50"
                            max="50"
                            value={editorLightness}
                            onChange={(e) => setEditorLightness(Number(e.target.value))}
                            className="w-full accent-emerald-500 cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tab 3: Curves Tone Grading with Live Curve Graph */}
                  {editorActiveTab === "curves" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                            Tone Curve Visualizer
                          </label>
                          <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold uppercase">
                            {editorCurvePreset.replace("_", " ")}
                          </span>
                        </div>

                        {/* Interactive / Visual SVG Curve Display */}
                        <div className="relative w-full h-44 rounded-2xl bg-[#09090f] border border-black/[0.1] dark:border-white/[0.1] p-3 shadow-inner overflow-hidden flex flex-col justify-between select-none">
                          <svg className="w-full h-full overflow-visible" viewBox="0 0 240 130" preserveAspectRatio="none">
                            <defs>
                              <linearGradient id="curveGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                                <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
                                <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                              </linearGradient>
                            </defs>

                            {/* 4x4 Grid lines */}
                            <line x1="60" y1="5" x2="60" y2="125" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                            <line x1="120" y1="5" x2="120" y2="125" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
                            <line x1="180" y1="5" x2="180" y2="125" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                            <line x1="10" y1="35" x2="230" y2="35" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                            <line x1="10" y1="65" x2="230" y2="65" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
                            <line x1="10" y1="95" x2="230" y2="95" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />

                            {/* Linear 45° baseline */}
                            <line x1="10" y1="125" x2="230" y2="5" stroke="rgba(255,255,255,0.18)" strokeDasharray="4 4" strokeWidth="1" />

                            {/* Area fill under curve */}
                            <path
                              d={
                                editorCurvePreset === "linear"
                                  ? "M 10,125 L 230,5 L 230,125 Z"
                                  : editorCurvePreset === "s_curve"
                                  ? "M 10,125 C 70,128 90,75 120,65 C 150,55 170,8 230,5 L 230,125 Z"
                                  : editorCurvePreset === "matte"
                                  ? "M 10,105 C 60,105 100,70 120,65 C 140,60 180,25 230,22 L 230,125 Z"
                                  : editorCurvePreset === "high_contrast"
                                  ? "M 10,125 C 65,125 90,95 120,65 C 150,35 175,5 230,5 L 230,125 Z"
                                  : "M 10,118 C 60,122 95,80 120,65 C 145,50 180,18 230,15 L 230,125 Z"
                              }
                              fill="url(#curveGradient)"
                            />

                            {/* Active Tone Curve Path */}
                            <path
                              d={
                                editorCurvePreset === "linear"
                                  ? "M 10,125 L 230,5"
                                  : editorCurvePreset === "s_curve"
                                  ? "M 10,125 C 70,128 90,75 120,65 C 150,55 170,8 230,5"
                                  : editorCurvePreset === "matte"
                                  ? "M 10,105 C 60,105 100,70 120,65 C 140,60 180,25 230,22"
                                  : editorCurvePreset === "high_contrast"
                                  ? "M 10,125 C 65,125 90,95 120,65 C 150,35 175,5 230,5"
                                  : "M 10,118 C 60,122 95,80 120,65 C 145,50 180,18 230,15"
                              }
                              fill="none"
                              stroke="#10b981"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                            />

                            {/* Control Nodes */}
                            <circle cx="10" cy={editorCurvePreset === "matte" ? 105 : editorCurvePreset === "moody" ? 118 : 125} r="3.5" fill="#10b981" />
                            <circle cx="60" cy={editorCurvePreset === "s_curve" ? 108 : editorCurvePreset === "matte" ? 92 : editorCurvePreset === "high_contrast" ? 110 : 95} r="3.5" fill="#34d399" />
                            <circle cx="120" cy="65" r="4.5" fill="#10b981" stroke="#ffffff" strokeWidth="1" />
                            <circle cx="180" cy={editorCurvePreset === "s_curve" ? 28 : editorCurvePreset === "matte" ? 38 : editorCurvePreset === "high_contrast" ? 20 : 35} r="3.5" fill="#34d399" />
                            <circle cx="230" cy={editorCurvePreset === "matte" ? 22 : editorCurvePreset === "moody" ? 15 : 5} r="3.5" fill="#10b981" />
                          </svg>

                          {/* Graph Axes Labels */}
                          <div className="flex items-center justify-between text-[8px] font-mono text-zinc-500 pt-1 border-t border-white/[0.06]">
                            <span>Shadows (0)</span>
                            <span>Midtones (128)</span>
                            <span>Highlights (255)</span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                          Curve Color Grading Presets
                        </label>
                        {[
                          { id: "linear", name: "Linear (Default)", desc: "Neutral flat tone response without contrast curve" },
                          { id: "s_curve", name: "S-Curve (High Definition)", desc: "Punchy contrast, deeper rich blacks, and luminous highlights" },
                          { id: "matte", name: "Faded Matte Film", desc: "Lifted darks, muted vintage blacks, and soft retro skin tones" },
                          { id: "high_contrast", name: "High Contrast Punch", desc: "Dramatic commercial shadows with crisp high dynamic range" },
                          { id: "moody", name: "Moody Blockbuster", desc: "Hollywood teal shadows with warm amber skin highlights" },
                        ].map((c) => (
                          <div
                            key={c.id}
                            onClick={() => setEditorCurvePreset(c.id)}
                            className={cn(
                              "p-3 rounded-xl border text-left cursor-pointer transition-all",
                              editorCurvePreset === c.id
                                ? "bg-emerald-500/10 border-emerald-500 text-emerald-950 dark:text-emerald-200 shadow-xs"
                                : "bg-zinc-50 dark:bg-zinc-900 border-zinc-200/70 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300"
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-mono font-bold">{c.name}</span>
                              {editorCurvePreset === c.id && <Check className="w-3.5 h-3.5 text-emerald-500" />}
                            </div>
                            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">{c.desc}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Tab 4: Typography & Text Overlay */}
                  {editorActiveTab === "text" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                          Overlay Caption / Watermark
                        </label>
                        <input
                          type="text"
                          value={editorTextOverlay}
                          onChange={(e) => setEditorTextOverlay(e.target.value)}
                          placeholder="Type overlay text (e.g. SUMMER 2026)..."
                          className="w-full bg-zinc-50 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-3 py-2 text-xs font-jakarta focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                          Position
                        </label>
                        <div className="grid grid-cols-3 gap-1.5 text-xs font-mono">
                          {["top", "center", "bottom"].map((pos) => (
                            <button
                              key={pos}
                              type="button"
                              onClick={() => setEditorTextPosition(pos)}
                              className={cn(
                                "py-1.5 rounded-xl border uppercase transition-all cursor-pointer font-bold",
                                editorTextPosition === pos
                                  ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-transparent"
                                  : "bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
                              )}
                            >
                              {pos}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                          <span>Font Size</span>
                          <span>{editorTextSize}px</span>
                        </div>
                        <input
                          type="range"
                          min="16"
                          max="72"
                          value={editorTextSize}
                          onChange={(e) => setEditorTextSize(Number(e.target.value))}
                          className="w-full accent-emerald-500 cursor-pointer"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                          Text Color
                        </label>
                        <div className="flex items-center gap-2">
                          {[
                            { color: "#ffffff", label: "White" },
                            { color: "#fbbf24", label: "Gold" },
                            { color: "#06b6d4", label: "Cyan" },
                            { color: "#ec4899", label: "Pink" },
                            { color: "#10b981", label: "Emerald" },
                            { color: "#18181b", label: "Black" },
                          ].map((c) => (
                            <button
                              key={c.color}
                              type="button"
                              onClick={() => setEditorTextColor(c.color)}
                              className={cn(
                                "w-7 h-7 rounded-full border-2 transition-transform cursor-pointer shadow-xs",
                                editorTextColor === c.color ? "scale-115 border-emerald-500" : "border-white/30"
                              )}
                              style={{ backgroundColor: c.color }}
                              title={c.label}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tab 5: Dimensions & Resize */}
                  {editorActiveTab === "resize" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-black/[0.06] dark:border-white/[0.06]">
                        <div>
                          <span className="text-xs font-bold text-zinc-900 dark:text-white block">Custom Canvas Resize</span>
                          <span className="text-[10px] font-mono text-zinc-500">Rescale pixels with Lanczos resampling</span>
                        </div>
                        <input
                          type="checkbox"
                          checked={editorResizeEnabled}
                          onChange={(e) => setEditorResizeEnabled(e.target.checked)}
                          className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                        />
                      </div>

                      {editorResizeEnabled && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                            <div>
                              <label className="text-[10px] uppercase text-zinc-500 block mb-1">Width (px)</label>
                              <input
                                type="number"
                                value={editorWidth}
                                onChange={(e) => setEditorWidth(Number(e.target.value))}
                                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-3 py-2"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] uppercase text-zinc-500 block mb-1">Height (px)</label>
                              <input
                                type="number"
                                value={editorHeight}
                                onChange={(e) => setEditorHeight(Number(e.target.value))}
                                className="w-full bg-zinc-50 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-3 py-2"
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                              Quick Dimension Presets
                            </label>
                            <div className="grid grid-cols-2 gap-1.5 font-mono text-xs">
                              {[
                                { label: "1080p FHD (1920x1080)", w: 1920, h: 1080 },
                                { label: "2K QHD (2560x1440)", w: 2560, h: 1440 },
                                { label: "4K UHD (3840x2160)", w: 3840, h: 2160 },
                                { label: "Square (1080x1080)", w: 1080, h: 1080 },
                                { label: "Story (1080x1920)", w: 1080, h: 1920 },
                              ].map((p) => (
                                <button
                                  key={p.label}
                                  type="button"
                                  onClick={() => {
                                    setEditorWidth(p.w);
                                    setEditorHeight(p.h);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 text-[11px] truncate text-left hover:border-emerald-500 cursor-pointer"
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 6: Export, Compression & Super-Resolution */}
                  {editorActiveTab === "export" && (
                    <div className="space-y-4 animate-in fade-in duration-150">
                      <div className="space-y-2">
                        <label className="text-[10px] font-mono uppercase tracking-widest text-zinc-500 font-bold block">
                          Output Format
                        </label>
                        <div className="grid grid-cols-3 gap-1.5 font-mono text-xs">
                          {[
                            { id: "png", label: "PNG (Lossless)" },
                            { id: "jpeg", label: "JPEG (Photo)" },
                            { id: "webp", label: "WEBP (Compact)" },
                          ].map((fmt) => (
                            <button
                              key={fmt.id}
                              type="button"
                              onClick={() => setEditorOutputFormat(fmt.id)}
                              className={cn(
                                "py-2 rounded-xl border text-center transition-all cursor-pointer font-bold",
                                editorOutputFormat === fmt.id
                                  ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 border-transparent"
                                  : "bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400"
                              )}
                            >
                              {fmt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono text-zinc-600 dark:text-zinc-400">
                          <span>Compression Quality</span>
                          <span className="font-bold">{editorCompressionQuality}%</span>
                        </div>
                        <input
                          type="range"
                          min="40"
                          max="100"
                          value={editorCompressionQuality}
                          onChange={(e) => setEditorCompressionQuality(Number(e.target.value))}
                          className="w-full accent-emerald-500 cursor-pointer"
                        />
                        <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                          <span>Smaller File</span>
                          <span>Maximum Clarity</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-black/[0.06] dark:border-white/[0.06]">
                        <div>
                          <span className="text-xs font-bold text-zinc-900 dark:text-white block">AI Super-Resolution 4K</span>
                          <span className="text-[10px] font-mono text-zinc-500">Sharpen micro-textures & double resolution</span>
                        </div>
                        <input
                          type="checkbox"
                          checked={editorUpscale}
                          onChange={(e) => setEditorUpscale(e.target.checked)}
                          className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  {/* Primary Save & Export Action Button */}
                  <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.06] space-y-2">
                    <button
                      type="button"
                      onClick={handleApplyImageEdit}
                      disabled={processingImageEdit}
                      className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-heading font-bold text-xs tracking-tight shadow-md transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {processingImageEdit ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Rendering & Exporting...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Save & Export to Vault ({editorOutputFormat.toUpperCase()})</span>
                        </>
                      )}
                    </button>

                    {lastExportedResult && (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2 animate-in fade-in">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            Exported: {lastExportedResult.filename} ({lastExportedResult.format?.toUpperCase() || editorOutputFormat.toUpperCase()})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDirectDownload(lastExportedResult.url, lastExportedResult.filename)}
                          disabled={downloadingMaster}
                          className="w-full py-2 rounded-lg bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 font-bold text-xs font-heading flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:opacity-90 transition-all disabled:opacity-50"
                        >
                          {downloadingMaster ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                          <span>{downloadingMaster ? "Downloading..." : `Download ${lastExportedResult.filename}`}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsEditorDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsEditorDragOver(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsEditorDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleEditorImageUpload(file);
                }}
                onClick={() => editorFileInputRef.current?.click()}
                className={cn(
                  "border-2 border-dashed rounded-3xl aspect-[16/9] max-w-2xl mx-auto flex flex-col items-center justify-center gap-4 p-8 sm:p-12 transition-all cursor-pointer relative overflow-hidden",
                  isEditorDragOver
                    ? "border-emerald-500 bg-emerald-500/10 scale-[1.01]"
                    : "border-zinc-300 dark:border-zinc-700/80 hover:border-emerald-500/60 bg-zinc-50/70 dark:bg-[#0d0d15]/70 shadow-lg"
                )}
              >
                {uploadingEditorImage ? (
                  <div className="flex flex-col items-center gap-3 w-full max-w-xs">
                    <Loader2 className="h-9 w-9 animate-spin text-emerald-500" />
                    <div className="w-full bg-zinc-200 dark:bg-zinc-800 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="bg-emerald-500 h-full rounded-full transition-all duration-150"
                        style={{ width: `${editorUploadProgress}%` }}
                      />
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      Uploading from PC... {editorUploadProgress}%
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center border border-emerald-500/20 shadow-sm">
                      <Upload className="h-7 w-7" />
                    </div>
                    <div className="text-center space-y-1.5 max-w-md">
                      <p className="text-base font-heading font-bold text-zinc-900 dark:text-white">
                        Drag & drop image here, or select an upload method
                      </p>
                      <p className="text-xs text-zinc-400 font-mono">
                        PNG, JPG, WEBP • AI Relighting, BG Removal, 4K Upscale & Color Grading
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3 pt-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => editorFileInputRef.current?.click()}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        <span>Upload from PC</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openVaultPicker("editor")}
                        className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-white/[0.06] hover:bg-zinc-200 dark:hover:bg-white/[0.1] text-zinc-800 dark:text-zinc-200 font-semibold text-xs border border-black/10 dark:border-white/10 flex items-center gap-2 transition-all cursor-pointer shadow-sm"
                      >
                        <FolderArchive className="w-4 h-4 text-sky-400" />
                        <span>Pick from Vault</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* State D1: Multi-Reference Images & Character Consistency Suite (2-Column Studio Workspace) */}
        {!loading && !loadingVariations && !variationsResult && (studioMode === "image_variations" || ((referenceDrawerOpen || refImages.length > 0) && !result)) && (
          <div className="w-full max-w-7xl mx-auto px-2 sm:px-4 pb-6 sm:pb-8 py-1 animate-in fade-in duration-300">
            <div className="bg-white dark:bg-[#0e0e16] border border-black/[0.08] dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 lg:p-6 shadow-xl space-y-4 sm:space-y-5 text-left mb-3">
              {/* Header Bar */}
              <div className="flex items-center justify-between border-b border-black/[0.06] dark:border-white/[0.06] pb-3 sm:pb-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center border border-sky-500/20 shrink-0">
                    <ImagePlus className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-heading font-extrabold text-zinc-950 dark:text-white">
                        Image Variations & Style Directives
                      </h3>
                      {refImages.length > 0 && (
                        <span className="text-[9.5px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-500/20">
                          {refImages.length} ATTACHED
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 font-jakarta line-clamp-1">
                      Multi-reference guidance, consistency locks, negative prompt exclusion & advanced sampling controls.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!prompt.trim()) return;
                      if (agenticPlan) {
                        setShowAgenticDrawer(true);
                      } else {
                        handlePlanAgenticPoses();
                      }
                    }}
                    disabled={!prompt.trim() || isPlanningAgentic || isGeneratingAgentic}
                    className={cn(
                      "flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-heading font-bold text-white transition-all whitespace-nowrap shrink-0 shadow-sm",
                      !prompt.trim()
                        ? "opacity-40 cursor-not-allowed bg-zinc-800 text-zinc-400 border border-white/10"
                        : "agentic-moving-border cursor-pointer active:scale-95"
                    )}
                    title={!prompt.trim() ? "Enter a prompt first to use Agentic mode" : "Agentic Multi-Pose Studio"}
                  >
                    <span>
                      {isPlanningAgentic
                        ? "Planning..."
                        : isGeneratingAgentic
                        ? "Rendering..."
                        : "Agentic"}
                    </span>
                  </button>

                  {referenceDrawerOpen && (
                    <button
                      type="button"
                      onClick={() => setReferenceDrawerOpen(false)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                      title="Close Reference Panel"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* 2-Column Horizontal Layout Grid: side-by-side on desktop */}
              <div className="grid gap-4 sm:gap-5 items-stretch grid-cols-1 lg:grid-cols-2">
                {/* ── LEFT COLUMN: Reference Images & Character Consistency Locks ── */}
                <div className="p-3.5 sm:p-4 rounded-xl bg-zinc-50/60 dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] space-y-3.5 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase font-bold tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-sky-500" />
                        <span>Reference Images ({refImages.length})</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openVaultPicker("reference")}
                          className="text-[10px] font-mono text-sky-600 dark:text-sky-400 hover:text-sky-500 flex items-center gap-1 cursor-pointer transition-colors px-2 py-0.5 rounded-lg border border-sky-500/20 bg-sky-500/10 hover:bg-sky-500/20 font-medium"
                          title="Pick reference from Vault"
                        >
                          <FolderArchive className="w-3 h-3" />
                          <span>From Vault</span>
                        </button>
                        {refImages.length > 0 && (
                          <button
                            type="button"
                            onClick={clearAllRefImages}
                            className="text-[10px] font-mono text-rose-500 hover:text-rose-600 flex items-center gap-1 cursor-pointer transition-colors px-2 py-0.5 rounded-lg hover:bg-rose-500/10 font-medium"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Spacious Drag and Drop Strip */}
                    <div
                      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (e.dataTransfer.files?.length) {
                          handleMultiRefUpload(e.dataTransfer.files);
                        }
                      }}
                      onClick={() => multiRefFileInputRef.current?.click()}
                      className="rounded-xl border-2 border-dashed border-sky-200 dark:border-sky-500/30 hover:border-sky-500 bg-sky-50/40 dark:bg-sky-500/[0.03] hover:bg-sky-50/70 dark:hover:bg-sky-500/[0.06] py-3.5 px-4 text-center cursor-pointer transition-all flex items-center justify-center gap-3 group"
                    >
                      <input
                        ref={multiRefFileInputRef}
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.length) {
                            handleMultiRefUpload(e.target.files);
                          }
                          e.target.value = "";
                        }}
                      />
                      {uploadingMultiRef ? (
                        <Loader2 className="w-4 h-4 text-sky-600 animate-spin shrink-0" />
                      ) : (
                        <div className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-500/20 flex items-center justify-center text-sky-600 dark:text-sky-400 group-hover:scale-110 transition-transform shrink-0">
                          <Upload className="w-3.5 h-3.5" />
                        </div>
                      )}
                      <div className="text-left leading-tight">
                        <p className="text-xs font-bold text-sky-700 dark:text-sky-300 font-heading">
                          {uploadingMultiRef ? `Uploading... ${multiRefUploadProgress}%` : "Drop References or Tap to Upload"}
                        </p>
                        <p className="text-[10px] text-zinc-400 font-mono">
                          JPG, PNG, WEBP • Up to 25MB
                        </p>
                      </div>
                    </div>

                    {/* Attached Thumbnails Carousel */}
                    {refImages.length > 0 && (
                      <div className="space-y-1 pt-0.5 animate-in fade-in duration-200">
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
                          {refImages.map((img, idx) => (
                            <div key={idx} className="relative group shrink-0">
                              <img
                                src={getMediaUrl(img.url)}
                                alt={img.name}
                                className="w-10 h-10 rounded-lg object-cover border border-zinc-200 dark:border-zinc-700 shadow-xs"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeRefImage(idx);
                                }}
                                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-600 text-zinc-500 hover:text-rose-500 shadow-xs flex items-center justify-center transition-transform cursor-pointer"
                                title="Remove image"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Character Consistency Locks (Compact 1-row grid on desktop) */}
                    <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-[#111118] border border-black/[0.06] dark:border-white/[0.08] space-y-2 shadow-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-700 dark:text-zinc-300 font-bold">
                            Consistency Locks
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const anyOn = lockFace || lockDress || lockJewelry || lockBackground;
                            const nextVal = !anyOn;
                            setLockFace(nextVal);
                            setLockDress(nextVal);
                            setLockJewelry(nextVal);
                            setLockBackground(nextVal);
                          }}
                          className={cn(
                            "flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-mono font-bold transition-all cursor-pointer border shadow-xs select-none",
                            (lockFace || lockDress || lockJewelry || lockBackground)
                              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40"
                              : "bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700"
                          )}
                        >
                          <span>{(lockFace || lockDress || lockJewelry || lockBackground) ? "ALL ON" : "ALL OFF"}</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                        <label className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lockFace}
                            onChange={(e) => setLockFace(e.target.checked)}
                            className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3 w-3 cursor-pointer"
                          />
                          <span className="text-[10.5px]">Face</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lockDress}
                            onChange={(e) => setLockDress(e.target.checked)}
                            className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3 w-3 cursor-pointer"
                          />
                          <span className="text-[10.5px]">Dress</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lockJewelry}
                            onChange={(e) => setLockJewelry(e.target.checked)}
                            className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3 w-3 cursor-pointer"
                          />
                          <span className="text-[10.5px]">Jewelry</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={lockBackground}
                            onChange={(e) => setLockBackground(e.target.checked)}
                            className="rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500 h-3 w-3 cursor-pointer"
                          />
                          <span className="text-[10.5px]">Background</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Jewellery Reference Suite Launcher */}
                  <div className="mt-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <div className="flex items-center justify-between p-2.5 sm:p-3 rounded-xl bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent border border-amber-500/30 shadow-xs">
                      <div className="min-w-0">
                        <span className="text-xs font-heading font-bold text-zinc-900 dark:text-white block leading-tight truncate">
                          Jewellery Reference Suite
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 truncate block">
                          3-Column Pro Presets & Macro Prompts
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowJewellerySuite(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-heading font-bold shadow-xs transition-all cursor-pointer shrink-0 select-none border border-amber-400/40"
                        title="Open 3-Column Jewellery Styling Suite"
                      >
                        <Gem className="w-3.5 h-3.5" />
                        <span>Open Suite</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* ── RIGHT COLUMN: Negative Prompt ── */}
                <div className="p-3.5 sm:p-4 rounded-xl bg-zinc-50/60 dark:bg-white/[0.02] border border-black/[0.06] dark:border-white/[0.06] space-y-3.5 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase font-bold tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5 text-zinc-500" />
                        <span>Negative Prompt (Exclude)</span>
                      </span>
                      {negativePrompt && (
                        <button
                          type="button"
                          onClick={() => setNegativePrompt("")}
                          className="text-[10px] font-mono text-zinc-400 hover:text-rose-500 cursor-pointer transition-colors"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <textarea
                      value={negativePrompt}
                      onChange={(e) => setNegativePrompt(e.target.value)}
                      placeholder="e.g. blurry, low quality, extra fingers, deformed face, bad anatomy, distorted textures, overexposed..."
                      className="w-full h-32 sm:h-36 bg-white dark:bg-[#111118] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-3 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 font-mono resize-none leading-relaxed shadow-xs"
                    />
                    {/* Quick Exclude Chips */}
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider block font-semibold">
                        Quick Exclude Presets:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {["blurry", "extra fingers", "watermark", "deformed face", "low quality", "mutated hands", "bad anatomy", "overexposed"].map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              if (!negativePrompt.includes(tag)) {
                                setNegativePrompt((prev) => (prev ? `${prev}, ${tag}` : tag));
                              }
                            }}
                            className="px-2.5 py-1 rounded-md text-[10px] font-mono bg-white dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-white/[0.08] hover:text-zinc-900 dark:hover:text-white border border-black/[0.06] dark:border-white/[0.06] text-zinc-500 dark:text-zinc-400 transition-colors cursor-pointer shadow-2xs"
                          >
                            +{tag}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── FULL WIDTH: Advanced Synthesis & Latent Engine ── */}
              <div className="mt-3.5 sm:mt-4 rounded-2xl border border-black/[0.08] dark:border-white/[0.08] bg-white/80 dark:bg-[#0c0c14]/90 backdrop-blur-md p-3.5 sm:p-4 space-y-3 shadow-md relative overflow-hidden transition-all">
                {/* Header */}
                <div className="flex items-center justify-between pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-lg bg-zinc-800 dark:bg-zinc-700 text-zinc-200 flex items-center justify-center shadow-xs border border-zinc-700/50">
                      <Sliders className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-heading font-extrabold uppercase tracking-wide text-zinc-900 dark:text-white block">
                          Advanced Synthesis & Latent Engine
                        </span>
                        <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-zinc-100 dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-300 font-bold border border-zinc-200 dark:border-white/[0.1]">
                          V2
                        </span>
                      </div>
                      <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-jakarta">
                        CFG adherence • Sampling steps • Variation drift • Deterministic seeding
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedInfo((p) => !p)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[10px] font-mono transition-all flex items-center gap-1 cursor-pointer select-none",
                        showAdvancedInfo
                          ? "bg-zinc-800 text-white dark:bg-white dark:text-zinc-950 font-bold border border-transparent shadow-xs"
                          : "bg-white dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white border border-black/[0.08] dark:border-white/[0.08] shadow-2xs"
                      )}
                      title="Model compatibility details"
                    >
                      <Info className="w-3 h-3 text-zinc-500 dark:text-zinc-400" />
                      <span>Model Support</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdvancedSettingsOpen((p) => !p)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[10px] font-mono transition-all flex items-center gap-1.5 cursor-pointer select-none font-bold border shadow-xs",
                        advancedSettingsOpen
                          ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 border-zinc-900 dark:border-white"
                          : "bg-zinc-100 hover:bg-zinc-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.12] text-zinc-800 dark:text-zinc-200 border-black/[0.08] dark:border-white/[0.1]"
                      )}
                    >
                      <span>{advancedSettingsOpen ? "Collapse" : "Expand"}</span>
                      <ChevronDown className={cn("w-3 h-3 transition-transform duration-200", advancedSettingsOpen && "rotate-180")} />
                    </button>
                  </div>
                </div>

                {advancedSettingsOpen && (
                  <div className="space-y-2.5 pt-1 animate-in fade-in duration-200">
                    {showAdvancedInfo && (
                      <div className="rounded-xl bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200 dark:border-white/[0.08] p-2.5 text-xs space-y-1 transition-all animate-in fade-in duration-200">
                        <div className="flex items-center gap-1 font-semibold text-zinc-800 dark:text-zinc-200 text-[10.5px] font-mono">
                          <Info className="w-3 h-3 shrink-0 text-zinc-500" />
                          <span>Supported Generative Engines & Hardware Calibration:</span>
                        </div>
                        <p className="text-[10px] leading-relaxed text-zinc-600 dark:text-zinc-400 font-jakarta">
                          • <strong>Direct Hardware Guidance:</strong> Flux.1 (Schnell/Dev), SD 3.5, and SDXL directly calibrate against CFG and Step values.<br />
                          • <strong>Cloud Multimodal:</strong> Google Gemini 2.5 and OpenAI automatically calibrate guidance and drift weights.
                        </p>
                      </div>
                    )}

                    {/* Controls Grid (4 Primary Cards across full width) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {/* 1. CFG Scale Card */}
                      <div className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-[#13131e] border border-black/[0.06] dark:border-white/[0.06] hover:border-zinc-400 dark:hover:border-zinc-600 transition-all space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 flex items-center justify-center">
                              <Gauge className="w-3 h-3" />
                            </div>
                            <div>
                              <span className="text-[11px] font-mono font-bold text-zinc-800 dark:text-zinc-200 block">CFG Guidance Scale</span>
                              <span className="text-[9px] text-zinc-400 font-mono">
                                {cfgScale < 6 ? "Creative Freedom" : cfgScale <= 9 ? "Balanced Realism" : "Strict Prompt Match"}
                              </span>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.08] text-zinc-800 dark:text-zinc-200 font-mono font-bold text-[10.5px] border border-black/[0.08] dark:border-white/[0.1] shadow-2xs">
                            {cfgScale.toFixed(1)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min="1"
                          max="20"
                          step="0.5"
                          value={cfgScale}
                          onChange={(e) => setCfgScale(Number(e.target.value))}
                          className="w-full accent-zinc-700 dark:accent-zinc-300 cursor-pointer h-1 bg-zinc-200 dark:bg-zinc-800 rounded-full transition-all"
                        />
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          {[
                            { label: "5.0", val: 5.0 },
                            { label: "7.5", val: 7.5 },
                            { label: "10.0", val: 10.0 },
                            { label: "14.0", val: 14.0 },
                          ].map((item) => (
                            <button
                              key={item.label}
                              type="button"
                              onClick={() => setCfgScale(item.val)}
                              className={cn(
                                "flex-1 py-1 rounded-md text-[9.5px] font-mono transition-all cursor-pointer border text-center font-semibold",
                                cfgScale === item.val
                                  ? "bg-zinc-800 dark:bg-white border-zinc-900 dark:border-white text-white dark:text-zinc-950 font-bold shadow-2xs"
                                  : "bg-zinc-50 dark:bg-white/[0.03] border-black/[0.05] dark:border-white/[0.05] text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                              )}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 2. Sampling Steps Card */}
                      <div className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-[#13131e] border border-black/[0.06] dark:border-white/[0.06] hover:border-zinc-400 dark:hover:border-zinc-600 transition-all space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 flex items-center justify-center">
                              <Layers className="w-3 h-3" />
                            </div>
                            <div>
                              <span className="text-[11px] font-mono font-bold text-zinc-800 dark:text-zinc-200 block">Sampling Iterations</span>
                              <span className="text-[9px] text-zinc-400 font-mono">
                                {samplingSteps <= 20 ? "Fast Turbo" : samplingSteps <= 35 ? "Studio Quality" : "Ultra Masterpiece"}
                              </span>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.08] text-zinc-800 dark:text-zinc-200 font-mono font-bold text-[10.5px] border border-black/[0.08] dark:border-white/[0.1] shadow-2xs">
                            {samplingSteps} steps
                          </span>
                        </div>
                        <input
                          type="range"
                          min="10"
                          max="50"
                          step="1"
                          value={samplingSteps}
                          onChange={(e) => setSamplingSteps(Number(e.target.value))}
                          className="w-full accent-zinc-700 dark:accent-zinc-300 cursor-pointer h-1 bg-zinc-200 dark:bg-zinc-800 rounded-full transition-all"
                        />
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          {[
                            { label: "15 Fast", val: 15 },
                            { label: "25 Bal", val: 25 },
                            { label: "35 Std", val: 35 },
                            { label: "50 Max", val: 50 },
                          ].map((item) => (
                            <button
                              key={item.label}
                              type="button"
                              onClick={() => setSamplingSteps(item.val)}
                              className={cn(
                                "flex-1 py-1 rounded-md text-[9.5px] font-mono transition-all cursor-pointer border text-center font-semibold",
                                samplingSteps === item.val
                                  ? "bg-zinc-800 dark:bg-white border-zinc-900 dark:border-white text-white dark:text-zinc-950 font-bold shadow-2xs"
                                  : "bg-zinc-50 dark:bg-white/[0.03] border-black/[0.05] dark:border-white/[0.05] text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                              )}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 3. Variation Drift & Resemblance Card (Denoising Strength) */}
                      <div className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-[#13131e] border border-black/[0.06] dark:border-white/[0.06] hover:border-zinc-400 dark:hover:border-zinc-600 transition-all space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 flex items-center justify-center">
                              <RefreshCw className="w-3 h-3" />
                            </div>
                            <div>
                              <span className="text-[11px] font-mono font-bold text-zinc-800 dark:text-zinc-200 block">Variation Drift</span>
                              <span className="text-[9px] text-zinc-400 font-mono">
                                {Math.round((1 - variationStrength) * 100)}% Resemblance
                              </span>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.08] text-zinc-800 dark:text-zinc-200 font-mono font-bold text-[10.5px] border border-black/[0.08] dark:border-white/[0.1] shadow-2xs">
                            {variationStrength.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.15"
                          max="0.95"
                          step="0.05"
                          value={variationStrength}
                          onChange={(e) => setVariationStrength(Number(e.target.value))}
                          className="w-full accent-zinc-700 dark:accent-zinc-300 cursor-pointer h-1 bg-zinc-200 dark:bg-zinc-800 rounded-full transition-all"
                        />
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          {[
                            { label: "0.35 Subtle", val: 0.35 },
                            { label: "0.65 Bal", val: 0.65 },
                            { label: "0.85 Max", val: 0.85 },
                          ].map((item) => (
                            <button
                              key={item.label}
                              type="button"
                              onClick={() => setVariationStrength(item.val)}
                              className={cn(
                                "flex-1 py-1 px-1 rounded-md text-[9px] font-mono transition-all cursor-pointer border text-center font-semibold truncate",
                                Math.abs(variationStrength - item.val) < 0.03
                                  ? "bg-zinc-800 dark:bg-white border-zinc-900 dark:border-white text-white dark:text-zinc-950 font-bold shadow-2xs"
                                  : "bg-zinc-50 dark:bg-white/[0.03] border-black/[0.05] dark:border-white/[0.05] text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                              )}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 4. Style & Perspective Exploration Toggle */}
                      <div className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-[#13131e] border border-black/[0.06] dark:border-white/[0.06] hover:border-zinc-400 dark:hover:border-zinc-600 transition-all flex flex-col justify-between space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 flex items-center justify-center">
                              <Camera className="w-3 h-3" />
                            </div>
                            <div>
                              <span className="text-[11px] font-mono font-bold text-zinc-800 dark:text-zinc-200 block">Perspective Exploration</span>
                              <span className="text-[9px] text-zinc-400 font-mono">Dynamic multi-angle</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setStyleExploration((p) => !p)}
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[9.5px] font-mono font-bold transition-all cursor-pointer border shadow-2xs flex items-center gap-1",
                              styleExploration
                                ? "bg-zinc-800 text-white dark:bg-white dark:text-zinc-950 border-zinc-900 dark:border-white"
                                : "bg-zinc-100 dark:bg-zinc-800 text-zinc-400 border-zinc-300 dark:border-zinc-700"
                            )}
                          >
                            <span className={cn("w-1.5 h-1.5 rounded-full", styleExploration ? "bg-white dark:bg-zinc-950 animate-pulse" : "bg-zinc-400")} />
                            <span>{styleExploration ? "Active" : "Locked"}</span>
                          </button>
                        </div>
                        <p className="text-[9.5px] text-zinc-500 dark:text-zinc-400 font-jakarta leading-relaxed">
                          {styleExploration
                            ? "Samples diverse camera angles while holding facial identity constant."
                            : "Camera perspective is strictly locked to match reference."}
                        </p>
                        <div className="flex items-center gap-1 pt-0.5">
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-white/[0.04] text-zinc-500 dark:text-zinc-400">Frontal</span>
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-white/[0.04] text-zinc-500 dark:text-zinc-400">45° Portrait</span>
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-white/[0.04] text-zinc-500 dark:text-zinc-400">Rim Orbit</span>
                        </div>
                      </div>
                    </div>

                    {/* Row: Seed Randomizer & Save Preset */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                      {/* Seed Control */}
                      <div className="p-2.5 rounded-xl bg-white dark:bg-[#13131e] border border-black/[0.06] dark:border-white/[0.06] space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold">
                          <span className="text-zinc-700 dark:text-zinc-300 flex items-center gap-1 uppercase">
                            <Dices className="w-3 h-3 text-zinc-500" />
                            <span>Deterministic Seed</span>
                          </span>
                          <span className={cn("text-[9.5px] font-mono px-1.5 py-0.2 rounded-md", seed ? "bg-zinc-100 dark:bg-white/[0.08] text-zinc-800 dark:text-zinc-200 font-bold" : "text-zinc-400")}>
                            {seed ? `#${seed}` : "Auto"}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={seed}
                            onChange={(e) => setSeed(e.target.value)}
                            placeholder="Enter seed or roll..."
                            className="flex-1 min-w-0 bg-zinc-50 dark:bg-[#1a1a28] border border-black/[0.08] dark:border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                          />
                          <button
                            type="button"
                            onClick={() => setSeed(String(Math.floor(Math.random() * 899999999) + 100000000))}
                            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 dark:bg-zinc-700 dark:hover:bg-zinc-600 text-white text-xs font-mono font-bold transition-all cursor-pointer shadow-sm active:scale-95 shrink-0 flex items-center gap-1"
                            title="Generate Random Seed"
                          >
                            <Dices className="w-3 h-3 animate-spin-once" />
                            <span>Roll</span>
                          </button>
                          {seed && (
                            <button
                              type="button"
                              onClick={() => setSeed("")}
                              className="p-1.5 rounded-lg border border-black/[0.08] dark:border-white/[0.08] text-zinc-400 hover:text-zinc-700 dark:hover:text-white cursor-pointer transition-colors"
                              title="Clear Seed"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Save Preset */}
                      <div className="p-2.5 rounded-xl bg-white dark:bg-[#13131e] border border-black/[0.06] dark:border-white/[0.06] space-y-1.5 shadow-xs">
                        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold">
                          <span className="text-zinc-700 dark:text-zinc-300 flex items-center gap-1 uppercase">
                            <Bookmark className="w-3 h-3 text-zinc-500" />
                            <span>Preset Profiles</span>
                          </span>
                          <span className="text-[9.5px] text-zinc-400 font-mono">
                            {savedPresetsList.length} saved
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={presetName}
                            onChange={(e) => setPresetName(e.target.value)}
                            placeholder="Preset name..."
                            className="flex-1 min-w-0 bg-zinc-50 dark:bg-[#1a1a28] border border-black/[0.08] dark:border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-400 shadow-2xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!presetName.trim()) {
                                alert("Please enter a name for the preset.");
                                return;
                              }
                              try {
                                const newPreset = {
                                  id: `preset_${Date.now()}`,
                                  name: presetName.trim(),
                                  prompt,
                                  negativePrompt,
                                  model,
                                  aspectRatio,
                                  quality,
                                  resolution,
                                  lens,
                                  aperture,
                                  lighting,
                                  filmStock,
                                  cfgScale,
                                  samplingSteps,
                                  variationStrength,
                                  styleExploration,
                                  createdAt: new Date().toISOString(),
                                };
                                const existing = JSON.parse(localStorage.getItem("omnistudio_image_presets") || "[]");
                                existing.push(newPreset);
                                localStorage.setItem("omnistudio_image_presets", JSON.stringify(existing));
                                setSavedPresetsList(existing);
                                alert(`Preset "${presetName.trim()}" saved to your Local Workspace!`);
                                setPresetName("");
                              } catch (_) {
                                alert("Failed to save preset to local workspace.");
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-mono text-xs font-bold transition-all cursor-pointer whitespace-nowrap shadow-sm active:scale-95 flex items-center gap-1"
                          >
                            <Bookmark className="w-3 h-3" />
                            <span>Save</span>
                          </button>
                        </div>

                        {/* Quick-Load Presets List */}
                        {savedPresetsList.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <span className="text-[9.5px] font-mono text-zinc-400">Apply:</span>
                            {savedPresetsList.map((p) => (
                              <div
                                key={p.id}
                                onClick={() => handleLoadPreset(p)}
                                className="group flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 hover:bg-zinc-200 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.06] hover:border-zinc-400 dark:hover:border-zinc-500 text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white text-[10px] font-mono cursor-pointer transition-all shadow-2xs"
                                title={`Click to apply: CFG ${p.cfgScale}, Steps ${p.samplingSteps}, Drift ${p.variationStrength}`}
                              >
                                <Bookmark className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
                                <span className="font-semibold">{p.name}</span>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeletePreset(p.id, e)}
                                  className="text-zinc-400 hover:text-rose-500 ml-0.5 p-0.5 cursor-pointer opacity-70 group-hover:opacity-100 transition-opacity"
                                  title="Delete Preset"
                                >
                                  <X className="w-2 h-2" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Action Footer: Agentic + Generate Variations */}
              <div className="mt-3.5 pt-3.5 border-t border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-zinc-50/90 dark:bg-white/[0.02] p-3 sm:p-3.5 rounded-xl border border-black/[0.04] dark:border-white/[0.04]">
                {/* Left Meta Information / Status */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300 text-xs font-mono font-semibold">
                    <Sliders className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span>Reference: {refImageUrl ? (refImageUrl.split("/").pop()?.slice(0, 16) || "Active Face") : (refImages.length > 0 ? `${refImages.length} Image(s)` : "None (Prompt Mode)")}</span>
                  </div>
                  <div className="flex items-center gap-1 bg-white dark:bg-zinc-800/80 px-2 py-0.5 rounded-md border border-black/[0.06] dark:border-white/[0.06] text-xs font-mono text-zinc-600 dark:text-zinc-300">
                    <span>Batch:</span>
                    {[1, 2, 4].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setBatchSize(cnt)}
                        className={cn(
                          "px-1.5 py-0.5 rounded font-bold transition-all cursor-pointer",
                          batchSize === cnt
                            ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 shadow-xs"
                            : "hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-500 dark:text-zinc-400"
                        )}
                      >
                        {cnt}x
                      </button>
                    ))}
                  </div>
                  <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 font-semibold">
                    Cost: ₹{currentTotalSpendInr.toFixed(2)}
                  </span>
                </div>

                {/* Right Primary Action Buttons: Agentic + Generate Variations */}
                <div className="flex items-center gap-2 shrink-0 ml-auto w-full sm:w-auto justify-end">
                  {/* Agentic Action Button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (!prompt.trim()) return;
                      if (agenticPlan) {
                        setShowAgenticDrawer(true);
                      } else {
                        handlePlanAgenticPoses();
                      }
                    }}
                    disabled={!prompt.trim() || isPlanningAgentic || isGeneratingAgentic || loading}
                    className={cn(
                      "flex-1 sm:flex-initial flex items-center justify-center px-3.5 py-1.5 rounded-lg text-white font-heading font-bold text-xs tracking-tight transition-all whitespace-nowrap shadow-sm",
                      !prompt.trim()
                        ? "opacity-40 cursor-not-allowed bg-zinc-800 text-zinc-400 border border-white/10"
                        : "agentic-moving-border cursor-pointer active:scale-95"
                    )}
                    title={!prompt.trim() ? "Enter a prompt first to use Agentic mode" : "Agentic Multi-Pose Studio"}
                  >
                    <span>
                      {isPlanningAgentic
                        ? "Planning..."
                        : isGeneratingAgentic
                        ? "Rendering..."
                        : "Agentic"}
                    </span>
                  </button>

                  {/* Generate Variations Button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (!refImageUrl && refImages.length > 0) {
                        setRefImageUrl(refImages[0].url);
                      }
                      generateBulkVariations();
                    }}
                    disabled={loading || loadingVariations || (!refImageUrl && refImages.length === 0 && !activeCharacter)}
                    className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:bg-zinc-300 dark:disabled:bg-zinc-800 disabled:text-zinc-500 dark:disabled:text-zinc-500 font-heading font-bold text-xs tracking-tight transition-all cursor-pointer shadow-sm active:scale-95 whitespace-nowrap"
                  >
                    {loadingVariations ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>Synthesizing...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
                        <span>Generate Variations ({batchSize}x)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* State D: Idle Showcase Hero (only shown if not in variations and no references attached) */}
        {!loading && !loadingVariations && !result && !variationsResult && studioMode !== "image_editor" && studioMode !== "image_variations" && !referenceDrawerOpen && refImages.length === 0 && (
          <div className="w-full flex flex-col items-center justify-center text-center space-y-3 py-2 pb-48 sm:pb-56 animate-in fade-in duration-300">
            {/* Visual Overlapping Gallery Cards */}
            <div className="flex items-center justify-center gap-2 sm:gap-2.5 py-2 overflow-hidden max-w-sm sm:max-w-md mx-auto">
              <div className="w-14 sm:w-16 h-20 sm:h-24 rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] shadow-sm transform -rotate-6 transition-transform hover:rotate-0 hover:scale-[1.02]">
                <img
                  src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80"
                  alt="Fashion Portrait"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="w-14 sm:w-16 h-20 sm:h-24 rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] shadow-md transform -translate-y-1.5 hover:scale-[1.02] transition-transform">
                <img
                  src="https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=400&q=80"
                  alt="Sculpture Art"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="w-14 sm:w-16 h-20 sm:h-24 rounded-xl overflow-hidden border border-black/[0.06] dark:border-white/[0.06] shadow-sm transform rotate-6 transition-transform hover:rotate-0 hover:scale-[1.02]">
                <img
                  src="https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&w=400&q=80"
                  alt="Neon Architecture"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            {/* Hero Headlines */}
            <div className="space-y-1.5 max-w-md sm:max-w-lg mx-auto">
              <h1 className="text-base sm:text-lg font-bold font-heading tracking-tight text-zinc-950 dark:text-white uppercase">
                START CREATING WITH{" "}
                <span className="text-sky-600 dark:text-sky-400 underline decoration-sky-500/30">
                  {activeModel.label}
                </span>
              </h1>
              <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 font-jakarta leading-normal max-w-md mx-auto">
                Describe a character, mood, or style — and watch it come to life with studio-grade lighting and precision optics.
              </p>
            </div>

            {/* Quick Inspiration Prompt Chips */}
            <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-xl pt-1">
              {INSPIRATION_PROMPTS.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(item.prompt)}
                  className="flex items-center px-2.5 py-1 rounded-full bg-white dark:bg-[#111118] hover:bg-sky-50 dark:hover:bg-sky-500/10 hover:text-sky-700 dark:hover:text-sky-300 border border-black/[0.06] dark:border-white/[0.06] hover:border-sky-200 dark:hover:border-sky-500/30 text-[10px] sm:text-[11px] font-jakarta text-zinc-700 dark:text-zinc-300 transition-all cursor-pointer font-medium shadow-xs whitespace-nowrap"
                >
                  <span>{item.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Floating Bottom Studio Dock: Completely hidden in Image Editor */}
      {studioMode !== "image_editor" && (
        promptDockCollapsed ? (
          <div
            onClick={() => setPromptDockCollapsed(false)}
            className={cn(
              "fixed bottom-6 right-0 z-50 pointer-events-auto flex justify-center px-4",
              isSidebarCollapsed ? "left-0 lg:left-16" : "left-0 lg:left-64",
              isAnyModalOpen && "opacity-0 pointer-events-none invisible"
            )}
          >
            <div className="w-full max-w-xl bg-white/95 dark:bg-[#111118]/95 backdrop-blur-2xl border border-black/[0.1] dark:border-white/[0.1] rounded-full shadow-2xl px-5 py-2.5 flex items-center justify-between cursor-pointer hover:border-emerald-500/50 transition-all duration-300 group">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-xs font-mono font-bold text-zinc-900 dark:text-white truncate">
                  Prompt Dock Minimized
                </span>
                {prompt.trim() && (
                  <span className="text-[11px] font-mono text-zinc-400 truncate hidden sm:inline">
                    • &ldquo;{prompt.slice(0, 45)}...&rdquo;
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPromptDockCollapsed(false);
                }}
                className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.08] text-xs font-mono text-zinc-700 dark:text-zinc-300 group-hover:bg-emerald-500 group-hover:text-white transition-colors cursor-pointer"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Expand Prompt Bar</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "fixed bottom-6 right-0 z-50 pointer-events-none flex justify-center px-3 sm:px-4",
              isSidebarCollapsed ? "left-0 lg:left-16" : "left-0 lg:left-64",
              isAnyModalOpen && "opacity-0 invisible"
            )}
          >
            <div
              ref={dockRef}
              data-lenis-prevent="true"
              className={cn(
                "pointer-events-auto bg-white/95 dark:bg-[#111118]/95 backdrop-blur-2xl border border-black/[0.1] dark:border-white/[0.1] rounded-2xl shadow-2xl p-3 sm:p-3.5 transition-[opacity,box-shadow,border-color] duration-200 space-y-2 glass-dock w-full",
                dockWidthMode === "compact"
                  ? "max-w-2xl xl:max-w-3xl"
                  : dockWidthMode === "full"
                  ? "max-w-6xl 2xl:max-w-7xl"
                  : "max-w-3xl xl:max-w-4xl 2xl:max-w-5xl",
                (loading || loadingVariations) && "lightning-border-active ring-2 ring-emerald-500/40"
              )}
            >
          <div className="shrink-0 flex items-center justify-between pb-1.5 border-b border-black/[0.06] dark:border-white/[0.06]">
            <span className="text-[10px] font-mono uppercase text-zinc-400 font-bold tracking-wider flex items-center gap-1.5">
              {(loading || loadingVariations) && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />}
              <span>{loading || loadingVariations ? "Active Diffusion Synthesis in Progress..." : studioMode === "image_variations" ? "Image Variations Studio" : "Diffusion Prompt & Model Dock"}</span>
            </span>

            <div className="flex items-center gap-1.5">
              {!isShiftedLeft && (
                <div className="flex items-center bg-black/5 dark:bg-white/5 rounded-lg p-0.5 border border-black/5 dark:border-white/5">
                  <button
                    type="button"
                    onClick={() => setDockWidthMode("compact")}
                    className={cn(
                      "px-2 py-0.5 rounded text-[9.5px] font-mono transition-all cursor-pointer",
                      dockWidthMode === "compact"
                        ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs font-bold"
                        : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300"
                    )}
                    title="Compact width"
                  >
                    Compact
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockWidthMode("standard")}
                    className={cn(
                      "px-2 py-0.5 rounded text-[9.5px] font-mono transition-all cursor-pointer",
                      dockWidthMode === "standard"
                        ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs font-bold"
                        : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300"
                    )}
                    title="Standard width"
                  >
                    Standard
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockWidthMode("full")}
                    className={cn(
                      "px-2 py-0.5 rounded text-[9.5px] font-mono transition-all cursor-pointer flex items-center gap-1",
                      dockWidthMode === "full"
                        ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs font-bold"
                        : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300"
                    )}
                    title="Full width (expand left & right)"
                  >
                    <span>Full Width</span>
                    <Maximize2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setPromptDockCollapsed(true)}
                className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-black dark:hover:text-white cursor-pointer transition-colors px-2 py-0.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
                title="Collapse Prompt Bar to view full canvas"
              >
                <span>Collapse Bar</span>
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Prompt Engineer 6 Quick-Modifier Bar */}
          <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider flex items-center gap-1 shrink-0 font-bold">
              <Sparkles className="w-3 h-3 text-indigo-500" />
              Prompt Engineer:
            </span>
            {[
              { label: "More Realistic", style: "more_realistic" },
              { label: "More Cinematic", style: "more_cinematic" },
              { label: "More Luxury", style: "more_luxury" },
              { label: "More Fashion", style: "more_fashion" },
              { label: "More Commercial", style: "more_commercial" },
              { label: "More Viral", style: "more_viral" },
            ].map((btn) => (
              <button
                key={btn.style}
                type="button"
                onClick={() => handleApplyPromptModifier(btn.style)}
                disabled={enhancingPrompt}
                className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-zinc-100 hover:bg-indigo-500/10 dark:bg-white/[0.05] dark:hover:bg-indigo-500/10 border border-zinc-200/80 dark:border-white/10 hover:border-indigo-500/40 text-zinc-700 dark:text-zinc-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <span>{btn.label}</span>
              </button>
            ))}

            <div className="shrink-0 ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setApplyBrandKit((prev) => !prev)}
                className={cn(
                  "px-3 py-1 rounded-full text-[11px] font-mono font-bold border transition-all flex items-center gap-1.5 cursor-pointer select-none",
                  applyBrandKit
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40 shadow-xs ring-2 ring-emerald-500/20"
                    : "bg-zinc-100 dark:bg-white/[0.05] text-zinc-500 dark:text-zinc-400 border-black/[0.08] dark:border-white/[0.08] hover:text-zinc-800 dark:hover:text-zinc-200"
                )}
                title="Tap to toggle Brand Kit injection ON / OFF (Default: OFF)"
              >
                <Palette className={cn("w-3 h-3 transition-colors", applyBrandKit ? "text-emerald-500" : "text-zinc-400")} />
                <span>Brand Kit</span>
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full transition-all",
                    applyBrandKit ? "bg-emerald-500 animate-pulse" : "bg-zinc-400"
                  )}
                />
              </button>

              <button
                type="button"
                onClick={() => setBrandKitModalOpen(true)}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                title="Configure Brand Guidelines & Palette"
              >
                <Sliders className="w-3 h-3" />
              </button>

              <div className="px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-zinc-100 dark:bg-zinc-800/80 text-zinc-500 dark:text-zinc-400 border border-zinc-200/60 dark:border-zinc-700/60 shrink-0">
                {prompt.length} / 1,000 chars
              </div>
            </div>
          </div>

          {/* Row 1: Professional Studio Prompt Input Bar */}
          <div
            onClick={(e) => {
              const target = e.target as HTMLElement;
              if (!target.closest("button") && !target.closest("input") && !target.closest("[data-popover-content]")) {
                promptTextareaRef.current?.focus();
              }
            }}
            className={cn(
              "relative flex flex-col rounded-2xl bg-zinc-50 dark:bg-white/[0.04] border transition-all p-2.5 space-y-2 cursor-text",
              isShiftedLeft ? "flex-1 min-h-[120px] flex flex-col justify-between" : "shrink-0",
              enhancingPrompt
                ? "border-sky-500/60 ring-2 ring-sky-500/30 shadow-[0_0_22px_rgba(14, 165, 233,0.25)] dark:bg-sky-950/15"
                : "border-black/[0.08] dark:border-white/[0.08] focus-within:border-emerald-500/50 focus-within:ring-2 focus-within:ring-emerald-500/20"
            )}
          >
            {/* Embedded Badged Labels for Tagged References (INSIDE PROMPT BOX) */}
            {refImages.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-black/[0.06] dark:border-white/[0.06] w-full">
                <div className="flex items-center gap-1 text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-wider mr-1">
                  <AtSign className="w-3 h-3 text-emerald-500" />
                  <span>Tagged ({refImages.length}):</span>
                </div>
                {refImages.map((img, idx) => {
                  const tagName = (img.name || `ref_${idx + 1}`).replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_\-]/g, "_").toLowerCase();
                  return (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-medium shadow-xs hover:bg-emerald-500/20 transition-all select-none animate-in fade-in zoom-in-95 duration-150"
                    >
                      <img
                        src={getMediaUrl(img.url)}
                        alt={img.name}
                        className="w-5 h-5 rounded-full object-cover border border-emerald-500/40 shrink-0"
                      />
                      <span className="font-bold text-[11px] text-emerald-600 dark:text-emerald-400">@{tagName}</span>
                      <span className="text-[8px] font-mono font-bold uppercase px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-800 dark:text-emerald-200">
                        IMG
                      </span>
                      <button
                        type="button"
                        onClick={() => removeRefImage(idx)}
                        className="hover:text-rose-500 hover:bg-rose-500/10 rounded-full p-0.5 text-zinc-400 transition-colors cursor-pointer ml-0.5"
                        title={`Remove @${tagName}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
                <button
                  type="button"
                  onClick={() => multiRefFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed border-zinc-300 dark:border-zinc-700 hover:border-emerald-500 text-zinc-400 hover:text-emerald-500 text-[10px] font-mono transition-colors cursor-pointer"
                  title="Tag more reference images"
                >
                  <Plus className="w-3 h-3" />
                  <span>Tag More</span>
                </button>
              </div>
            )}

            <div className={cn("relative w-full flex items-start", isShiftedLeft ? "flex-1 min-h-[80px]" : "min-h-[56px]")}>
              {/* @ Mention Autocomplete Popover with Vault Assets & Direct Device Upload */}
              <MentionReferencePopover
                isOpen={mentionMenuOpen}
                query={mentionQuery}
                onClose={() => setMentionMenuOpen(false)}
                onSelect={handleSelectMention}
                onUploadClick={() => multiRefFileInputRef.current?.click()}
                currentRefs={refImages.map((img, i) => ({
                  id: `current_ref_${i}`,
                  url: img.url,
                  filename: img.name || `Ref ${i + 1}`,
                  tag: (img.name || `ref_${i + 1}`).replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_\-]/g, "_").toLowerCase(),
                  type: "image",
                  badge: "CURRENT REF",
                  source: "current",
                }))}
                isUploading={uploadingMultiRef}
              />

              <textarea
                ref={promptTextareaRef}
                value={prompt}
                onChange={(e) => {
                  const val = e.target.value;
                  setPrompt(val);

                  const cursorPos = e.target.selectionStart;
                  const textBefore = val.substring(0, cursorPos);
                  const match = textBefore.match(/(?:^|\s)@([a-zA-Z0-9_\.\-]*)$/);

                  if (match) {
                    setMentionQuery(match[1].toLowerCase());
                    setMentionMenuOpen(true);
                    const startIdx = cursorPos - match[1].length - 1;
                    setMentionAnchor({ start: startIdx, end: cursorPos });
                  } else {
                    setMentionMenuOpen(false);
                    setMentionAnchor(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && mentionMenuOpen) {
                    setMentionMenuOpen(false);
                    return;
                  }
                  if (e.key === "Enter" && !e.shiftKey && !mentionMenuOpen) {
                    e.preventDefault();
                    requestImageConfirm();
                  }
                }}
                placeholder={
                  studioMode === "text_to_image"
                    ? "Describe what you want to create (type @ to tag from Vault or upload)..."
                    : "Describe modifications or style directives (type @ to tag from Vault or upload)..."
                }
                className={cn(
                  "w-full bg-transparent border-none px-1.5 py-2 text-xs sm:text-sm text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none font-jakarta resize-none leading-relaxed overflow-y-auto custom-scrollbar select-text cursor-text relative z-10",
                  isShiftedLeft ? "flex-1 min-h-[80px]" : "min-h-[56px] max-h-48"
                )}
              />
            </div>

            {/* Bottom Actions Toolbar inside Message Box */}
            <div className="flex items-center justify-between pt-2 border-t border-black/[0.05] dark:border-white/[0.05] shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={enhancePromptText}
                  disabled={!prompt.trim() || enhancingPrompt}
                  className={cn(
                    "relative px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-all cursor-pointer flex items-center gap-1.5 select-none",
                    enhancingPrompt
                      ? "bg-gradient-to-r from-cyan-500 via-teal-400 to-emerald-500 text-white border-cyan-400/80 magic-pulse-active"
                      : "bg-white/80 dark:bg-white/[0.04] text-zinc-500 hover:text-cyan-600 dark:hover:text-cyan-400 border-black/[0.08] dark:border-white/[0.08] hover:border-cyan-500/30 hover:shadow-[0_0_8px_rgba(6,182,212,0.15)] disabled:opacity-30 hover:shadow-xs"
                  )}
                  title="Improve Prompt with AI Copilot (GPT-4o-mini & Gemini)"
                >
                  <Wand2 className={cn("w-3.5 h-3.5 transition-all duration-300", enhancingPrompt ? "text-white animate-spin [animation-duration:2s]" : "")} />
                  <span className="text-[10px] font-semibold">{enhancingPrompt ? "Enhancing..." : "Enhance"}</span>
                </button>

                {prompt.trim() && (
                  <button
                    type="button"
                    onClick={() => setPrompt("")}
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                    title="Clear prompt"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* 4 Bottom Action Icons: Save (Prompt Vault), Negative Prompt, Reference Images, Jewellery Suite */}
              <div className="flex items-center gap-1.5">
                {/* 1. Save (Prompt Vault) */}
                <button
                  type="button"
                  onClick={() => setPromptVaultOpen(true)}
                  className="p-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer flex items-center gap-1 bg-white/80 dark:bg-white/[0.04] text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 border-black/[0.08] dark:border-white/[0.08] hover:border-emerald-500/30 shadow-xs select-none"
                  title="Open Prompt Vault & Presets"
                >
                  <Bookmark className="w-3.5 h-3.5 text-emerald-500" />
                </button>

                {/* 2. Negative Prompt Toggle */}
                <button
                  type="button"
                  onClick={() => setShowNegativePrompt((p) => !p)}
                  className={cn(
                    "p-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer",
                    showNegativePrompt || negativePrompt
                      ? "bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 border-rose-300 dark:border-rose-500/30 shadow-sm font-bold"
                      : "bg-white/80 dark:bg-white/[0.04] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 border-black/[0.08] dark:border-white/[0.08]"
                  )}
                  title="Toggle Negative Prompt (Exclude elements)"
                >
                  <ShieldAlert className={cn("w-3.5 h-3.5", showNegativePrompt || negativePrompt ? "text-rose-500" : "text-zinc-400")} />
                </button>

                {/* 3. Reference Image Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    setReferenceDrawerOpen((p) => !p);
                  }}
                  className={cn(
                    "p-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer flex items-center gap-1",
                    referenceDrawerOpen || refImages.length > 0
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30 shadow-sm font-bold"
                      : "bg-white/80 dark:bg-white/[0.04] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 border-black/[0.08] dark:border-white/[0.08]"
                  )}
                  title="Toggle Reference Images & Character Consistency (Upload or tag references)"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-emerald-500" />
                  {refImages.length > 0 && <span className="text-[10px] font-bold">{refImages.length}</span>}
                </button>

                {/* 4. Jewellery Suite Launcher */}
                <button
                  type="button"
                  onClick={() => setShowJewellerySuite(true)}
                  className={cn(
                    "p-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer flex items-center gap-1",
                    showJewellerySuite
                      ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 shadow-sm"
                      : "bg-white/80 dark:bg-white/[0.04] text-zinc-500 hover:text-amber-600 dark:hover:text-amber-400 border-black/[0.08] dark:border-white/[0.08]"
                  )}
                  title="Open Jewellery Reference Suite (3-Column Luxury Presets)"
                >
                  <Gem className="w-3.5 h-3.5 text-amber-500" />
                </button>
              </div>
            </div>
          </div>

        {/* Negative Prompt Expandable Input */}
        {showNegativePrompt && (
          <div className="animate-in fade-in slide-in-from-bottom-1 duration-150">
            <input
              type="text"
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder="Negative prompt (e.g. blurry, extra fingers, low quality, artifacts, watermark)..."
              className="w-full bg-zinc-50 dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.08] rounded-xl px-3.5 py-1.5 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none font-mono focus:border-sky-500/50 focus:ring-2 focus:ring-sky-500/30 transition-all"
            />
          </div>
        )}

        {/* Reference Image Bar (In Variations Mode) */}
        {studioMode === "image_variations" && (
          <div className="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-zinc-50 dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.08] mt-2.5">
            <span className="text-[10px] font-mono text-zinc-500 uppercase shrink-0">REF:</span>
            {refImageUrl ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <img src={getMediaUrl(refImageUrl, 64)} alt="Ref" loading="lazy" decoding="async" className="w-7 h-7 rounded-md object-cover border border-zinc-200 dark:border-zinc-700 shadow-xs" />
                <span className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 truncate max-w-[100px]">
                  {refImageUrl.split("/").pop()?.slice(0, 16)}
                </span>
                <button onClick={() => setRefImageUrl("")} className="text-zinc-400 hover:text-red-500 transition-colors p-0.5 cursor-pointer shrink-0">
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <span className="text-[10px] text-zinc-400 italic font-mono">None</span>
            )}
            <div className="flex items-center gap-1.5 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => openVaultPicker("reference")}
                className="p-1.5 rounded-lg bg-white dark:bg-[#16161f] border border-black/[0.08] dark:border-white/[0.08] text-zinc-500 hover:text-sky-600 dark:hover:text-sky-400 hover:border-sky-200 dark:hover:border-sky-500/30 cursor-pointer transition-colors shadow-xs"
                title="Pick from Vault"
              >
                <FolderArchive className="w-3.5 h-3.5" />
              </button>
              <label
                className="p-1.5 rounded-lg bg-white dark:bg-[#16161f] border border-black/[0.08] dark:border-white/[0.08] text-zinc-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-200 dark:hover:border-emerald-500/30 cursor-pointer transition-colors shadow-xs"
                title="Upload Image"
              >
                {uploadingRef ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <input type="file" accept="image/*" className="hidden" disabled={uploadingRef} onChange={(e) => e.target.files?.[0] && handleRefFileUpload(e.target.files[0])} />
              </label>
            </div>
          </div>
        )}

        {/* Row 2: Bottom Control Pills Strip + Generate Button */}
        <div className={cn(
          "shrink-0 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-black/[0.06] dark:border-white/[0.06]",
          isShiftedLeft ? "mt-auto" : "mt-1.5"
        )}>
          {/* Left Controls Group */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* 1. Model Selector Pill */}
            <div className="relative">
              <button
                type="button"
                data-popover-trigger="true"
                onClick={() => {
                  const next = !modelPopoverOpen;
                  closeAllPopovers();
                  setModelPopoverOpen(next);
                }}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-heading font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 shadow-2xs",
                  modelPopoverOpen 
                    ? "bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/20 text-sky-700 dark:text-sky-300" 
                    : "bg-white dark:bg-[#16161f] hover:bg-zinc-50 dark:hover:bg-white/[0.04] border-black/[0.08] dark:border-white/[0.08] text-zinc-900 dark:text-white"
                )}
              >
                <Sparkle className={cn("w-3 h-3", modelPopoverOpen ? "text-sky-500" : "text-emerald-500")} />
                <span>{activeModel.label}</span>
                <ChevronUp className={cn("w-3 h-3 text-zinc-400 transition-transform", modelPopoverOpen && "rotate-180")} />
              </button>

              {/* Model Selector Upward Popover */}
              {modelPopoverOpen && (
                <div
                  data-popover-content="true"
                  data-lenis-prevent="true"
                  className="absolute bottom-full left-0 mb-2 w-72 sm:w-80 md:w-88 max-w-[calc(100vw-24px)] rounded-2xl bg-white dark:bg-[#111118] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-2.5 z-[99999] animate-slide-up space-y-2"
                >
                  {/* Search Bar */}
                  <div className="relative">
                    <Search className="w-3 h-3 text-zinc-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={modelSearchQuery}
                      onChange={(e) => setModelSearchQuery(e.target.value)}
                      placeholder="Search models..."
                      className="w-full bg-zinc-50 dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.08] rounded-xl pl-7 pr-2.5 py-1.5 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none font-jakarta focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500/50 transition-all"
                    />
                  </div>

                  <div className="text-[10px] font-mono tracking-widest text-zinc-500 uppercase px-1 font-semibold flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-sky-500" />
                      <span>Featured Models</span>
                    </div>
                    <span className="text-[9px] text-zinc-400 font-normal font-mono">
                      {filteredModels.length} models
                    </span>
                  </div>

                  {/* Scrollable Model List */}
                  <div
                    data-lenis-prevent="true"
                    onWheel={(e) => e.stopPropagation()}
                    onTouchMove={(e) => e.stopPropagation()}
                    className="max-h-64 sm:max-h-72 overflow-y-auto overscroll-contain space-y-1 pr-1 custom-scrollbar"
                  >
                    {filteredModels.map((m) => {
                      const isSelected = model === m.value;
                      const isInactive = m.active === false;
                      return (
                        <button
                          key={m.value}
                          type="button"
                          onClick={() => {
                            setModel(m.value);
                            setModelPopoverOpen(false);
                          }}
                          className={cn(
                            "w-full flex items-start justify-between p-2 rounded-xl text-left transition-all font-jakarta cursor-pointer",
                            isSelected
                              ? "bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-500/20"
                              : "hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-zinc-700 dark:text-zinc-300 border border-transparent"
                          )}
                        >
                          <div className="space-y-0.5 min-w-0 pr-2">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold font-heading">{m.label}</span>
                              {isInactive ? (
                                <span className="text-[8.5px] font-mono font-bold px-1.5 py-0.2 rounded-full uppercase tracking-wider bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400">
                                  INACTIVE
                                </span>
                              ) : m.badge && (
                                <span
                                  className={cn(
                                    "text-[8.5px] font-mono font-bold px-1.5 py-0.2 rounded-full uppercase tracking-wider",
                                    m.badge === "PREMIUM"
                                      ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400"
                                      : m.badge === "NEW"
                                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400"
                                      : "bg-black/5 dark:bg-white/10 text-zinc-600 dark:text-zinc-300"
                                  )}
                                >
                                  {m.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[9.5px] text-zinc-500 dark:text-zinc-400 leading-snug line-clamp-1">
                              {isInactive ? "API Key required in Settings to activate" : m.description}
                            </p>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-1" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Aspect Ratio Pill */}
            <div className="relative">
              <button
                type="button"
                data-popover-trigger="true"
                onClick={() => {
                  const next = !ratioPopoverOpen;
                  closeAllPopovers();
                  setRatioPopoverOpen(next);
                }}
                className={cn(
                  "flex items-center justify-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs min-w-[54px]",
                  ratioPopoverOpen
                    ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold"
                    : "bg-white dark:bg-[#16161f] hover:bg-zinc-50 dark:hover:bg-white/[0.04] border-black/[0.08] dark:border-white/[0.08] text-zinc-800 dark:text-zinc-200"
                )}
                title="Select Aspect Ratio"
              >
                <Maximize2 className={cn("w-2.5 h-2.5", ratioPopoverOpen ? "text-emerald-500" : "text-zinc-400")} />
                <span>{aspectRatio}</span>
              </button>

              {ratioPopoverOpen && (
                <div
                  data-popover-content="true"
                  className="absolute bottom-full left-0 mb-2 w-52 max-w-[calc(100vw-24px)] rounded-xl bg-white dark:bg-[#111118] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-1.5 z-[99999] space-y-1 animate-slide-up"
                >
                  <div className="text-[10px] font-mono text-zinc-500 px-2 py-0.5 uppercase tracking-wider">
                    Aspect Ratio
                  </div>
                  {RATIOS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setAspectRatio(r.id);
                        setRatioPopoverOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer border",
                        aspectRatio === r.id
                          ? "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/20 font-bold"
                          : "bg-transparent border-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-zinc-700 dark:text-zinc-300"
                      )}
                    >
                      <span>{r.label}</span>
                      <span className="text-[9.5px] opacity-70">{r.sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Quality Pill */}
            <div className="relative">
              <button
                type="button"
                data-popover-trigger="true"
                onClick={() => {
                  const next = !qualityPopoverOpen;
                  closeAllPopovers();
                  setQualityPopoverOpen(next);
                }}
                className={cn(
                  "flex items-center justify-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs min-w-[62px]",
                  qualityPopoverOpen
                    ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold"
                    : "bg-white dark:bg-[#16161f] hover:bg-zinc-50 dark:hover:bg-white/[0.04] border-black/[0.08] dark:border-white/[0.08] text-zinc-800 dark:text-zinc-200"
                )}
                title="Select Quality Profile"
              >
                <Sun className={cn("w-2.5 h-2.5", qualityPopoverOpen ? "text-emerald-500" : "text-zinc-400")} />
                <span className="capitalize">{quality === "ultra" ? "Master" : quality === "hd" ? "High" : "Std"}</span>
              </button>

              {qualityPopoverOpen && (
                <div
                  data-popover-content="true"
                  className="absolute bottom-full left-0 mb-2 w-48 max-w-[calc(100vw-24px)] rounded-xl bg-white dark:bg-[#111118] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-1.5 z-[99999] space-y-1 animate-slide-up"
                >
                  <div className="text-[10px] font-mono text-zinc-500 px-2 py-0.5 uppercase tracking-wider">
                    Quality Profile
                  </div>
                  {QUALITIES.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setQuality(q.id);
                        setQualityPopoverOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer border",
                        quality === q.id
                          ? "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/20 font-bold"
                          : "bg-transparent border-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-zinc-700 dark:text-zinc-300"
                      )}
                    >
                      <span>{q.label}</span>
                      <span className="text-[9.5px] opacity-70">{q.sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 4. Resolution Pill */}
            <div className="relative">
              <button
                type="button"
                data-popover-trigger="true"
                onClick={() => {
                  const next = !resolutionPopoverOpen;
                  closeAllPopovers();
                  setResolutionPopoverOpen(next);
                }}
                className={cn(
                  "flex items-center justify-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs min-w-[56px]",
                  resolutionPopoverOpen
                    ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold"
                    : "bg-white dark:bg-[#16161f] hover:bg-zinc-50 dark:hover:bg-white/[0.04] border-black/[0.08] dark:border-white/[0.08] text-zinc-800 dark:text-zinc-200"
                )}
                title="Select Resolution"
              >
                <Gauge className={cn("w-2.5 h-2.5", resolutionPopoverOpen ? "text-emerald-500" : "text-zinc-400")} />
                <span className="uppercase">{resolution}</span>
              </button>

              {resolutionPopoverOpen && (
                <div
                  data-popover-content="true"
                  className="absolute bottom-full left-0 mb-2 w-48 max-w-[calc(100vw-24px)] rounded-xl bg-white dark:bg-[#111118] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-1.5 z-[99999] space-y-1 animate-slide-up"
                >
                  <div className="text-[10px] font-mono text-zinc-500 px-2 py-0.5 uppercase tracking-wider">
                    Output Resolution
                  </div>
                  {RESOLUTIONS.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => {
                        setResolution(res.id);
                        setResolutionPopoverOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono transition-colors cursor-pointer border",
                        resolution === res.id
                          ? "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/20 font-bold"
                          : "bg-transparent border-transparent hover:bg-zinc-50 dark:hover:bg-white/[0.04] text-zinc-700 dark:text-zinc-300"
                      )}
                    >
                      <span className="uppercase">{res.label}</span>
                      <span className="text-[9.5px] opacity-70">{res.sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 5. Optics Pill (Lenses / Apertures) */}
            <div className="relative">
              <button
                type="button"
                data-popover-trigger="true"
                onClick={() => {
                  const next = !opticsPopoverOpen;
                  closeAllPopovers();
                  setOpticsPopoverOpen(next);
                }}
                className={cn(
                  "hidden sm:flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs",
                  opticsPopoverOpen
                    ? "bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/20 text-sky-700 dark:text-sky-300"
                    : "bg-white dark:bg-[#16161f] hover:bg-zinc-50 dark:hover:bg-white/[0.04] border-black/[0.08] dark:border-white/[0.08] text-zinc-800 dark:text-zinc-200"
                )}
                title="Camera Optics & Lens"
              >
                <Camera className={cn("w-2.5 h-2.5", opticsPopoverOpen ? "text-sky-500" : "text-zinc-400")} />
                <span>{lens.split(" ")[0] || "Optics"}</span>
              </button>

              {opticsPopoverOpen && (
                <div
                  data-popover-content="true"
                  className="absolute bottom-full left-0 mb-2 w-72 max-w-[calc(100vw-24px)] max-h-[60vh] overflow-y-auto rounded-xl bg-white dark:bg-[#111118] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl p-2.5 z-[99999] space-y-2 font-mono text-xs animate-slide-up"
                >
                  {([
                    { title: "Focal Length & Lens", items: LENSES.map((l) => ({ id: l.id, label: l.label })), value: lens, set: setLens },
                    { title: "Aperture Depth of Field", items: APERTURES.map((a) => ({ id: a.id, label: a.label })), value: aperture, set: setAperture },
                    { title: "Lighting", items: LIGHTING_PRESETS.map((l) => ({ id: l.id, label: l.label })), value: lighting, set: setLighting },
                    { title: "Film Stock / Color Grade", items: FILM_STOCKS.map((f) => ({ id: f.id, label: f.label })), value: filmStock, set: setFilmStock },
                  ] as const).map((section, sIdx) => (
                    <div key={section.title} className="space-y-1.5">
                      <div className={cn(
                        "text-[10px] font-mono text-zinc-500 uppercase tracking-wider",
                        sIdx > 0 && "pt-1.5 border-t border-black/[0.06] dark:border-white/[0.06]"
                      )}>
                        {section.title}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {section.items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => section.set(item.id)}
                            className={cn(
                              "p-1.5 rounded-lg text-left border text-[10.5px] transition-colors cursor-pointer",
                              section.value === item.id
                                ? "bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/20 font-bold"
                                : "border-black/[0.06] dark:border-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.04]"
                            )}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setOpticsPopoverOpen(false)}
                    className="w-full mt-1 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-[10.5px] font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>

            {/* 6. Batch Stepper */}
            <div className="flex items-center bg-white dark:bg-[#16161f] border border-black/[0.08] dark:border-white/[0.08] rounded-lg px-1.5 py-0.5 text-[11px] font-mono text-zinc-800 dark:text-zinc-200 shadow-2xs">
              <button
                type="button"
                onClick={handleBatchDecrement}
                className="px-1 py-0.5 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer transition-colors"
                title="Decrease Batch"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
              <span className="px-1.5 font-bold tracking-wider">{imageCount}/4</span>
              <button
                type="button"
                onClick={handleBatchIncrement}
                className="px-1 py-0.5 hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer transition-colors"
                title="Increase Batch"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>

          {/* Action CTAs Group: Agentic + Generate side-by-side */}
          <div className={cn(
            "flex items-center gap-2",
            isShiftedLeft ? "w-full sticky bottom-0 bg-white/95 dark:bg-[#111118]/95 backdrop-blur-md pt-2 pb-0.5 z-20" : "shrink-0 ml-auto"
          )}>
            {/* Agentic Action Button */}
            <button
              type="button"
              onClick={() => {
                if (!prompt.trim()) return;
                if (agenticPlan) {
                  setShowAgenticDrawer(true);
                } else {
                  handlePlanAgenticPoses();
                }
              }}
              disabled={!prompt.trim() || isPlanningAgentic || isGeneratingAgentic || loading}
              className={cn(
                "flex items-center justify-center px-3.5 py-1.5 rounded-lg text-white font-heading font-bold text-xs tracking-tight transition-all whitespace-nowrap shadow-sm",
                isShiftedLeft ? "flex-1 min-w-0" : "shrink-0",
                !prompt.trim()
                  ? "opacity-40 cursor-not-allowed bg-zinc-800 text-zinc-400 border border-white/10"
                  : "agentic-moving-border cursor-pointer active:scale-95"
              )}
              title={!prompt.trim() ? "Enter a prompt first to use Agentic mode" : "Agentic Multi-Pose Studio"}
            >
              <span className="truncate">
                {isPlanningAgentic
                  ? "Planning..."
                  : isGeneratingAgentic
                  ? "Rendering..."
                  : "Agentic"}
              </span>
            </button>

            {/* Right Generate CTA Action Button */}
            <button
              type="button"
              onClick={requestImageConfirm}
              disabled={loading || loadingVariations || (!prompt.trim() && studioMode === "text_to_image")}
              className={cn(
                "flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:bg-zinc-300 dark:disabled:bg-zinc-800 disabled:text-zinc-500 dark:disabled:text-zinc-500 font-heading font-bold text-xs tracking-tight transition-all cursor-pointer shadow-sm active:scale-95 whitespace-nowrap",
                isShiftedLeft ? "flex-1 min-w-0" : "shrink-0"
              )}
            >
              {loading || loadingVariations ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">Synthesizing...</span>
                </>
              ) : (
                <>
                  <span>Generate</span>
                  <span className="font-mono text-[11px] font-semibold opacity-90 border-l border-white/20 pl-1.5 hidden sm:inline">
                    ₹{currentTotalSpendInr.toFixed(2)}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
    )
  )}

      {/* Spend Safeguard Confirmation Modal */}
      <GenerationConfirmModal
        isOpen={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={() => {
          setConfirmModalOpen(false);
          if (studioMode === "text_to_image") {
            generate();
          } else {
            generateBulkVariations();
          }
        }}
        details={confirmDetails}
        loading={loading || loadingVariations}
      />

      {/* Agentic Multi-Pose Plan Review Modal */}
      {showAgenticDrawer && agenticPlan && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/70 dark:bg-black/85 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => setShowAgenticDrawer(false)}
        >
          <div
            className="w-full max-w-2xl rounded-3xl bg-white dark:bg-[#0e0e16] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl flex flex-col max-h-[85vh] overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3 bg-zinc-50/50 dark:bg-zinc-900/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5 text-sky-500" />
                </div>
                <div>
                  <h3 className="font-heading font-bold text-sm sm:text-base text-zinc-950 dark:text-white">
                    Agentic Workflow Plan
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Character: {agenticPlan.character_name || "Locked Persona Identity"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAgenticDrawer(false)}
                className="p-2 rounded-xl text-zinc-400 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {agenticPlan.persona_anchor && (
              <div className="px-5 py-3 bg-sky-500/5 border-b border-sky-500/10">
                <span className="text-[10px] font-mono tracking-wider text-sky-500 uppercase font-bold block mb-1">
                  IMMUTABLE PERSONA ANCHOR (FACE & IDENTITY LOCK)
                </span>
                <p className="text-xs text-zinc-700 dark:text-zinc-300 font-sans leading-relaxed">
                  {agenticPlan.persona_anchor}
                </p>
              </div>
            )}

            <div className="p-4 sm:p-5 overflow-y-auto flex-1 custom-scrollbar space-y-3">
              {agenticPlan.poses?.map((pose: any, idx: number) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-2xl border border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/70 dark:bg-white/[0.02] flex items-start gap-3"
                >
                  <div className="w-7 h-7 rounded-xl bg-sky-600/10 text-sky-600 dark:text-sky-400 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                    {pose.pose_id || idx + 1}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-heading font-bold text-zinc-950 dark:text-white truncate">
                        {pose.title}
                      </h4>
                      {pose.framing && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-white/10 text-zinc-700 dark:text-zinc-300 font-semibold shrink-0">
                          {pose.framing}
                        </span>
                      )}
                    </div>
                    {pose.action && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed font-sans">
                        {pose.action}
                      </p>
                    )}
                    {pose.lighting && (
                      <p className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">
                        Lighting: {pose.lighting}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 sm:p-5 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3 bg-zinc-50/50 dark:bg-zinc-900/30">
              <button
                type="button"
                onClick={() => setShowAgenticDrawer(false)}
                className="px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-600 dark:text-zinc-400 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
              >
                Close Plan
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAgenticDrawer(false);
                  handleExecuteAgenticPoses();
                }}
                disabled={isGeneratingAgentic}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-heading font-extrabold shadow-md shadow-sky-600/20 transition-all cursor-pointer active:scale-95"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Execute Agentic Generation</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vault Picker Modal */}
      {vaultOpen && (
        <div 
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setVaultOpen(false)}
        >
          <div 
            className="w-full max-w-3xl rounded-3xl bg-white dark:bg-[#0e0e16] border border-black/[0.08] dark:border-white/[0.08] shadow-2xl flex flex-col max-h-[85vh] overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3 bg-zinc-50/50 dark:bg-zinc-900/30">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0 shadow-xs">
                  <FolderArchive className="h-5 w-5 text-sky-500" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-heading font-bold text-sm sm:text-base text-zinc-950 dark:text-white truncate">
                      Select {vaultPickerTarget === "editor" ? "Canvas Image" : "Reference Image"} from Vault
                    </h3>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 font-bold shrink-0">
                      {vaultImages.filter((img: any) => {
                        const name = typeof img === "string" ? img : (img.filename || "");
                        return !vaultSearch.trim() || name.toLowerCase().includes(vaultSearch.toLowerCase());
                      }).length} Assets
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    Pick any previously generated or uploaded asset to anchor your studio session
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setVaultOpen(false)} 
                className="w-8 h-8 rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Bar */}
            <div className="px-4 sm:px-5 py-3 border-b border-black/[0.06] dark:border-white/[0.06] bg-white dark:bg-[#0e0e16] flex items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={vaultSearch}
                  onChange={(e) => setVaultSearch(e.target.value)}
                  placeholder="Search assets by filename..."
                  className="w-full pl-9 pr-8 py-2 text-xs font-mono rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 text-zinc-900 dark:text-white placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500"
                />
                {vaultSearch && (
                  <button
                    type="button"
                    onClick={() => setVaultSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Solid, Non-Drifting Grid */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 custom-scrollbar min-h-[250px]">
              {loadingVault ? (
                <div className="py-20 text-center text-xs text-zinc-500 font-mono flex flex-col items-center gap-3">
                  <Loader2 className="w-8 h-8 animate-spin text-sky-500" />
                  <span>Loading Asset Vault library...</span>
                </div>
              ) : vaultImages.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <FolderArchive className="w-8 h-8 text-zinc-400 mx-auto" />
                  <p className="text-xs text-zinc-400 font-mono">No images found in your Vault.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {vaultImages
                    .filter((img: any) => {
                      const name = typeof img === "string" ? img : (img.filename || "");
                      return !vaultSearch.trim() || name.toLowerCase().includes(vaultSearch.toLowerCase());
                    })
                    .map((img, i) => {
                      const itemUrl = typeof img === "string" ? img : (img.url || (img.filename ? `/outputs/images/${img.filename}` : ""));
                      const itemName = typeof img === "string" ? img.split("/").pop() || "image.png" : (img.filename || "image.png");
                      if (!itemUrl) return null;

                      return (
                        <div
                          key={i}
                          onClick={() => {
                            const cleanUrl = (itemUrl || "").split("?")[0].split("#")[0];
                            if (vaultPickerTarget === "editor" || studioMode === "image_editor") {
                              setStudioMode("image_editor");
                              setEditorImageUrl(cleanUrl);
                              setOriginalEditorImageUrl(cleanUrl);
                              setPromptDockCollapsed(true);
                              window.dispatchEvent(new CustomEvent("omnistudio:collapse-sidebar"));
                            } else {
                              setRefImageUrl(cleanUrl);
                              setRefImages((prev) => {
                                if (prev.some((p) => p.url === cleanUrl)) return prev;
                                return [...prev, { url: cleanUrl, name: itemName }];
                              });
                            }
                            setVaultOpen(false);
                          }}
                          className="rounded-2xl overflow-hidden aspect-square border border-zinc-200 dark:border-zinc-800 hover:border-sky-500 hover:ring-2 hover:ring-sky-500/20 cursor-pointer transition-colors duration-150 relative group bg-zinc-950 select-none flex flex-col"
                        >
                          <LazyImage 
                            src={getMediaUrl(itemUrl)} 
                            alt={itemName} 
                            aspectRatio="aspect-square"
                            className="w-full h-full object-cover" 
                          />
                          
                          {/* Hover Overlay with 1-Click Select Badge (Solid, zero scale drift) */}
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex items-center justify-center p-2 backdrop-blur-[1px]">
                            <span className="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-[11px] font-heading font-bold shadow-md flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5" />
                              <span>Select Image</span>
                            </span>
                          </div>

                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent p-2.5 flex items-center justify-between">
                            <p className="text-[10px] text-zinc-200 font-mono truncate pr-1">{itemName}</p>
                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/15 text-white/90 shrink-0 font-bold">
                              IMG
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 sm:p-4 border-t border-black/[0.06] dark:border-white/[0.06] bg-zinc-50/50 dark:bg-zinc-900/30 flex items-center justify-between flex-wrap gap-2 text-xs font-mono text-zinc-500">
              <span className="text-[11px] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-sky-500" />
                <span>Selected asset will load into current session</span>
              </span>
              <button
                type="button"
                onClick={() => setVaultOpen(false)}
                className="px-4 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-mono text-xs transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* How It Works Studio Guide Modal */}
      <HowItWorksModal
        isOpen={howItWorksOpen}
        onClose={() => setHowItWorksOpen(false)}
      />

      {/* Brand Kit Modal */}
      <BrandKitModal
        isOpen={brandKitModalOpen}
        onClose={() => setBrandKitModalOpen(false)}
      />

      {/* Social Media Repurposer Modal */}
      <SocialRepurposerModal
        isOpen={socialModalOpen}
        onClose={() => setSocialModalOpen(false)}
        mediaUrl={socialMediaUrl || result?.url || editorImageUrl || ""}
        mediaType="image"
        prompt={prompt}
      />

      {/* Prompt Vault Modal */}
      <PromptVaultModal
        isOpen={promptVaultOpen}
        onClose={() => setPromptVaultOpen(false)}
        onSelectPrompt={(pText, negText) => {
          setPrompt(pText);
          if (negText) {
            setNegativePrompt(negText);
            setShowNegativePrompt(true);
          }
        }}
        currentPrompt={prompt}
        currentNegativePrompt={negativePrompt}
        studioType="image"
      />

      {/* 3-Column Jewellery Reference Suite Popup Modal */}
      <JewellerySuiteModal
        isOpen={showJewellerySuite}
        onClose={() => setShowJewellerySuite(false)}
        hasReferenceImage={refImages.length > 0 || Boolean(refImageUrl)}
        onSelectPrompt={(text, ratio) => {
          setPrompt(text);
          if (ratio) setAspectRatio(ratio);
          setLockJewelry(true);
        }}
        onUploadImage={(file) => handleMultiRefUpload([file])}
        onOpenVault={() => openVaultPicker("reference")}
      />
    </div>
  );
}
