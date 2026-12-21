"use client";

import { FcGoogle } from "react-icons/fc";
import { FaAws, FaMeta, FaMicrosoft } from "react-icons/fa6";
import { Cloud, Mail, Plug } from "lucide-react";

import React from "react";
import { cn } from "@/lib/utils";
import {
  FaInstagram,
  FaTiktok,
  FaYoutube,
  FaXTwitter,
  FaLinkedin,
  FaFacebook,
  FaThreads,
  FaPinterest,
  FaSnapchat,
  FaTelegram,
  FaWhatsapp,
  FaGoogle,
  FaBuilding,
  FaUsers,
  FaStore
} from "react-icons/fa6";
import { SiYoutubeshorts } from "react-icons/si";

export interface SocialIconProps {
  platform: string;
  className?: string;
  size?: number;
  showBg?: boolean;
  monochrome?: boolean;
}

function renderPlatformSvg(p: string, iconSize: number, iconClass: string) {
  if (p === "instagram" || p === "ig" || p === "insta") return <FaInstagram size={iconSize} className={iconClass} />;
  if (p === "tiktok" || p === "tt") return <FaTiktok size={iconSize} className={iconClass} />;
  if (p === "youtube_shorts" || p === "yt_shorts" || p === "shorts") return <SiYoutubeshorts size={iconSize} className={iconClass} />;
  if (p === "youtube_video" || p === "youtube_videos" || p === "youtube" || p === "yt") return <FaYoutube size={iconSize} className={iconClass} />;
  if (p === "twitter" || p === "x" || p === "x_twitter") return <FaXTwitter size={iconSize} className={iconClass} />;
  if (p === "linkedin_personal" || p === "linkedin" || p === "li") return <FaLinkedin size={iconSize} className={iconClass} />;
  if (p === "linkedin_company" || p === "linkedin_org") return <FaLinkedin size={iconSize} className={iconClass} />;
  if (p === "facebook_pages" || p === "facebook" || p === "fb") return <FaFacebook size={iconSize} className={iconClass} />;
  if (p === "facebook_groups" || p === "fb_groups") return <FaFacebook size={iconSize} className={iconClass} />;
  if (p === "threads") return <FaThreads size={iconSize} className={iconClass} />;
  if (p === "pinterest" || p === "pin") return <FaPinterest size={iconSize} className={iconClass} />;
  if (p === "snapchat_spotlight" || p === "snapchat" || p === "sc") return <FaSnapchat size={iconSize} className={iconClass} />;
  if (p === "telegram_channels" || p === "telegram" || p === "tg") return <FaTelegram size={iconSize} className={iconClass} />;
  if (p === "whatsapp_channels" || p === "whatsapp" || p === "wa") return <FaWhatsapp size={iconSize} className={iconClass} />;
  if (p === "google_business" || p === "gbp") return <FaStore size={iconSize} className={iconClass} />;
  return <span className="font-mono font-bold text-[10px]">{p.slice(0, 2).toUpperCase()}</span>;
}

export default function SocialIcon({
  platform,
  className = "w-5 h-5",
  size = 20,
  showBg = true,
  monochrome = false,
}: SocialIconProps) {
  const p = platform.toLowerCase();
  const extra = {
    google: monochrome ? FaGoogle : FcGoogle, meta: FaMeta, microsoft: FaMicrosoft,
    onedrive: Cloud, s3: FaAws, smtp: Mail, apify: Plug, hostinger: Plug,
  }[p];
  const dimension = showBg ? Math.round(size * 0.68) : size;
  if (extra || ["gdrive", "google_drive", "drive"].includes(p)) {
    const Mark = extra;
    const color = monochrome ? "currentColor" : p === "s3" ? "#e48a08" : "#1676db";
    return (
      <span aria-hidden="true" style={{ width: size, height: size, color }}
        className={cn("inline-flex shrink-0 items-center justify-center", showBg && "rounded-xl bg-white shadow-sm ring-1 ring-black/5", className)}>
        {Mark ? <Mark size={dimension} fill={p === "onedrive" ? "currentColor" : undefined} /> :
          <svg width={dimension} height={dimension} viewBox="0 0 36 32" fill="currentColor">
            <path fill={monochrome ? undefined : "#0066da"} d="M0 21 6 31 12 21Z"/>
            <path fill={monochrome ? undefined : "#00ac47"} d="M0 21 12 0h12L12 21Z"/>
            <path fill={monochrome ? undefined : "#2684fc"} d="M6 31 12 21h12l6 10Z"/>
            <path fill={monochrome ? undefined : "#ffba00"} d="M12 0h12l12 21H24Z"/>
            <path fill={monochrome ? undefined : "#00832d"} d="M12 0h12l-6 10.5Z"/>
            <path fill={monochrome ? undefined : "#ea4335"} d="M24 21h12l-6 10Z"/>
          </svg>}
      </span>
    );
  }
  const iconSize = showBg ? Math.round(size * 0.58) : size;

  if (monochrome) {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl flex items-center justify-center shrink-0 border transition-all duration-200",
            "bg-zinc-100 dark:bg-zinc-800/80 border-zinc-200/80 dark:border-zinc-700/60 text-zinc-700 dark:text-zinc-300 shadow-xs",
            className
          )}
        >
          {renderPlatformSvg(p, iconSize, "shrink-0")}
        </span>
      );
    }
    return (
      <span className={cn("inline-flex items-center justify-center text-zinc-700 dark:text-zinc-300 shrink-0", className)}>
        {renderPlatformSvg(p, size, "shrink-0")}
      </span>
    );
  }

  // 1. INSTAGRAM
  if (p === "instagram" || p === "ig" || p === "insta") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl flex items-center justify-center shrink-0 shadow-xs bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888] text-white",
            className
          )}
        >
          <FaInstagram size={iconSize} />
        </span>
      );
    }
    return <FaInstagram size={size} className={cn("text-[#E1306C] shrink-0", className)} />;
  }

  // 2. TIKTOK
  if (p === "tiktok" || p === "tt") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-black flex items-center justify-center shrink-0 shadow-xs text-white border border-zinc-800",
            className
          )}
        >
          <FaTiktok size={iconSize} className="drop-shadow-[1px_1px_0px_rgba(37,244,238,0.9)]" />
        </span>
      );
    }
    return <FaTiktok size={size} className={cn("text-black dark:text-white shrink-0", className)} />;
  }

  // 3. YOUTUBE SHORTS
  if (p === "youtube_shorts" || p === "yt_shorts" || p === "shorts") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#FF0000] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <SiYoutubeshorts size={iconSize} />
        </span>
      );
    }
    return <SiYoutubeshorts size={size} className={cn("text-[#FF0000] shrink-0", className)} />;
  }

  // 4. YOUTUBE VIDEO
  if (p === "youtube_video" || p === "youtube" || p === "yt") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#FF0000] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <FaYoutube size={iconSize} />
        </span>
      );
    }
    return <FaYoutube size={size} className={cn("text-[#FF0000] shrink-0", className)} />;
  }

  // 5. X (TWITTER)
  if (p === "twitter" || p === "x" || p === "x_twitter") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-black flex items-center justify-center shrink-0 shadow-xs text-white border border-zinc-800",
            className
          )}
        >
          <FaXTwitter size={iconSize} />
        </span>
      );
    }
    return <FaXTwitter size={size} className={cn("text-black dark:text-white shrink-0", className)} />;
  }

  // 6. LINKEDIN PERSONAL
  if (p === "linkedin_personal" || p === "linkedin" || p === "li") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#0A66C2] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <FaLinkedin size={iconSize} />
        </span>
      );
    }
    return <FaLinkedin size={size} className={cn("text-[#0A66C2] shrink-0", className)} />;
  }

  // 7. LINKEDIN COMPANY
  if (p === "linkedin_company" || p === "linkedin_org") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#0A66C2] flex items-center justify-center shrink-0 shadow-xs text-white relative",
            className
          )}
        >
          <FaLinkedin size={iconSize} />
          <span className="absolute -bottom-0.5 -right-0.5 bg-zinc-950 text-white rounded-full p-0.5 border border-white/40 shadow-xs">
            <FaBuilding className="w-2 h-2 text-white" />
          </span>
        </span>
      );
    }
    return (
      <span className="relative inline-flex items-center">
        <FaLinkedin size={size} className={cn("text-[#0A66C2] shrink-0", className)} />
        <FaBuilding className="w-2.5 h-2.5 text-zinc-600 dark:text-zinc-300 absolute -bottom-0.5 -right-0.5" />
      </span>
    );
  }

  // 8. FACEBOOK PAGES
  if (p === "facebook_pages" || p === "facebook" || p === "fb") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#1877F2] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <FaFacebook size={iconSize} />
        </span>
      );
    }
    return <FaFacebook size={size} className={cn("text-[#1877F2] shrink-0", className)} />;
  }

  // 9. FACEBOOK GROUPS
  if (p === "facebook_groups" || p === "fb_groups") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#1877F2] flex items-center justify-center shrink-0 shadow-xs text-white relative",
            className
          )}
        >
          <FaFacebook size={iconSize} />
          <span className="absolute -bottom-0.5 -right-0.5 bg-zinc-950 text-white rounded-full p-0.5 border border-white/40 shadow-xs">
            <FaUsers className="w-2 h-2 text-white" />
          </span>
        </span>
      );
    }
    return (
      <span className="relative inline-flex items-center">
        <FaFacebook size={size} className={cn("text-[#1877F2] shrink-0", className)} />
        <FaUsers className="w-2.5 h-2.5 text-zinc-600 dark:text-zinc-300 absolute -bottom-0.5 -right-0.5" />
      </span>
    );
  }

  // 10. THREADS
  if (p === "threads") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-black flex items-center justify-center shrink-0 shadow-xs text-white border border-zinc-800",
            className
          )}
        >
          <FaThreads size={iconSize} />
        </span>
      );
    }
    return <FaThreads size={size} className={cn("text-black dark:text-white shrink-0", className)} />;
  }

  // 11. PINTEREST
  if (p === "pinterest" || p === "pin") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#E60023] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <FaPinterest size={iconSize} />
        </span>
      );
    }
    return <FaPinterest size={size} className={cn("text-[#E60023] shrink-0", className)} />;
  }

  // 12. SNAPCHAT
  if (p === "snapchat_spotlight" || p === "snapchat" || p === "sc") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#FFFC00] flex items-center justify-center shrink-0 shadow-xs text-black border border-yellow-400",
            className
          )}
        >
          <FaSnapchat size={iconSize} />
        </span>
      );
    }
    return <FaSnapchat size={size} className={cn("text-[#FFFC00] shrink-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]", className)} />;
  }

  // 13. TELEGRAM
  if (p === "telegram_channels" || p === "telegram" || p === "tg") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#24A1DE] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <FaTelegram size={iconSize} />
        </span>
      );
    }
    return <FaTelegram size={size} className={cn("text-[#24A1DE] shrink-0", className)} />;
  }

  // 14. WHATSAPP
  if (p === "whatsapp_channels" || p === "whatsapp" || p === "wa") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#25D366] flex items-center justify-center shrink-0 shadow-xs text-white",
            className
          )}
        >
          <FaWhatsapp size={iconSize} />
        </span>
      );
    }
    return <FaWhatsapp size={size} className={cn("text-[#25D366] shrink-0", className)} />;
  }

  // 15. GOOGLE BUSINESS PROFILE
  if (p === "google_business" || p === "gbp") {
    if (showBg) {
      return (
        <span
          style={{ width: size, height: size }}
          className={cn(
            "rounded-xl bg-[#4285F4] flex items-center justify-center shrink-0 shadow-xs text-white relative",
            className
          )}
        >
          <FaStore size={iconSize} />
          <span className="absolute -bottom-0.5 -right-0.5 bg-white text-[#4285F4] rounded-full p-0.5 shadow-xs">
            <FaGoogle className="w-1.5 h-1.5" />
          </span>
        </span>
      );
    }
    return (
      <span className="relative inline-flex items-center">
        <FaStore size={size} className={cn("text-[#4285F4] shrink-0", className)} />
        <FaGoogle className="w-2.5 h-2.5 text-[#EA4335] absolute -bottom-0.5 -right-0.5" />
      </span>
    );
  }

  // Generic Fallback
  return (
    <span
      style={{ width: size, height: size }}
      className={cn(
        "rounded-xl bg-zinc-700 flex items-center justify-center shrink-0 text-white font-bold text-[10px]",
        className
      )}
    >
      {platform.slice(0, 2).toUpperCase()}
    </span>
  );
}
