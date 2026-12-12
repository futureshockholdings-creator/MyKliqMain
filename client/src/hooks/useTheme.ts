import React, { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UserTheme } from "@shared/schema";
import { ensureContrast, getAccessibleForeground, getContrastRatio } from "@/lib/colorUtils";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { getGlitterBackground } from "@/lib/glitterBackground";
import { useAuth } from "./useAuth";

// localStorage key for theme persistence (survives hard refresh)
const THEME_STORAGE_KEY = 'mykliq_user_theme';

// Get cached theme from localStorage (synchronous, runs immediately)
const getCachedTheme = (): Partial<UserTheme> | null => {
  try {
    const cached = localStorage.getItem(THEME_STORAGE_KEY);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {
    console.warn('[Theme] Failed to read cached theme:', e);
  }
  return null;
};

// Save theme to localStorage for instant application on next load
const cacheTheme = (theme: Partial<UserTheme>) => {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
  } catch (e) {
    console.warn('[Theme] Failed to cache theme:', e);
  }
};

export function applySavedTheme(theme: Partial<UserTheme>) {
  applyTheme(theme);
  cacheTheme(theme);
}

// Helper function to determine if a color is light or dark based on luminance
const isLightColor = (hex: string): boolean => {
  try {
    if (!hex || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    // Calculate relative luminance
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.5;
  } catch {
    return false;
  }
};

// Helper function to convert hex to HSL
const hexToHsl = (hex: string) => {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;

  if (max === min) {
    h = s = 0;
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
      default: h = 0;
    }
    h /= 6;
  }

  return `${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`;
};

// Safe helper to convert hex to HSL with validation
const safeHexToHsl = (hex: string | undefined, context: string = ''): string | null => {
  try {
    // Validate: must be 6-digit hex color
    if (hex && /^#[0-9A-Fa-f]{6}$/.test(hex)) {
      return hexToHsl(hex);
    }
    if (hex && context) {
      console.warn(`Invalid hex color for ${context}: ${hex}`);
    }
  } catch (error) {
    console.warn(`Failed to convert hex to HSL for ${context}`, error);
  }
  return null;
};

// Safe helper to convert accessible foreground color with validation
const safeAccessibleForeground = (bgColor: string): string | null => {
  try {
    // First validate the background color input is a valid 6-digit hex
    if (!bgColor || !/^#[0-9A-Fa-f]{6}$/.test(bgColor)) {
      console.warn(`Invalid background color for foreground calculation: ${bgColor}`);
      return null;
    }
    
    const foregroundHex = getAccessibleForeground(bgColor);
    // Validate: must be 6-digit hex color
    if (foregroundHex && /^#[0-9A-Fa-f]{6}$/.test(foregroundHex)) {
      return hexToHsl(foregroundHex);
    }
  } catch (error) {
    console.warn(`Failed to calculate accessible foreground for ${bgColor}`, error);
  }
  return null;
};

// Apply theme to document root
const applyTheme = (theme: Partial<UserTheme>) => {
  const root = document.documentElement;
  
  if (theme.primaryColor) {
    const primaryHsl = safeHexToHsl(theme.primaryColor, 'primaryColor');
    if (primaryHsl) {
      root.style.setProperty('--primary', `hsl(${primaryHsl})`);
      root.style.setProperty('--mykliq-pink', `hsl(${primaryHsl})`);
      
      // Auto-calculate accessible foreground color for primary
      const primaryForegroundHsl = safeAccessibleForeground(theme.primaryColor);
      if (primaryForegroundHsl) {
        root.style.setProperty('--primary-foreground', `hsl(${primaryForegroundHsl})`);
      }
    }
  }
  
  if (theme.secondaryColor) {
    const secondaryHsl = safeHexToHsl(theme.secondaryColor, 'secondaryColor');
    if (secondaryHsl) {
      root.style.setProperty('--secondary', `hsl(${secondaryHsl})`);
      root.style.setProperty('--mykliq-blue', `hsl(${secondaryHsl})`);
      
      // Auto-calculate accessible foreground color for secondary
      const secondaryForegroundHsl = safeAccessibleForeground(theme.secondaryColor);
      if (secondaryForegroundHsl) {
        root.style.setProperty('--secondary-foreground', `hsl(${secondaryForegroundHsl})`);
      }
    }
  }
  
  // Auto-calculate navigation colors if navBgColor is set
  if (theme.navBgColor) {
    const navHsl = safeHexToHsl(theme.navBgColor, 'navBgColor');
    if (navHsl) {
      root.style.setProperty('--sidebar', `hsl(${navHsl})`);
      const navForegroundHsl = safeAccessibleForeground(theme.navBgColor);
      if (navForegroundHsl) {
        root.style.setProperty('--sidebar-foreground', `hsl(${navForegroundHsl})`);
      }
    }
  }
  
  // Auto-calculate card foreground if card background is customizable
  if (theme.backgroundColor) {
    const cardForegroundHsl = safeAccessibleForeground(theme.backgroundColor);
    if (cardForegroundHsl) {
      root.style.setProperty('--card-foreground', `hsl(${cardForegroundHsl})`);
      root.style.setProperty('--foreground', `hsl(${cardForegroundHsl})`);
    }
  }
  
  // Auto-calculate muted-foreground based on hardcoded muted background
  // --muted is always hsl(0, 0%, 9.4%) (dark), so foreground must be light for WCAG AA
  const mutedBg = '#171717'; // RGB equivalent of hsl(0, 0%, 9.4%)
  const mutedForegroundHsl = safeAccessibleForeground(mutedBg);
  if (mutedForegroundHsl) {
    root.style.setProperty('--muted-foreground', `hsl(${mutedForegroundHsl})`);
  }
  // Otherwise keep the base CSS value (white) which is already WCAG AA compliant
  
  if (theme.fontFamily) {
    const fontMap = {
      comic: 'Comic Neue, Comic Sans MS, cursive',
      helvetica: 'Helvetica, sans-serif',
      times: 'Times New Roman, serif',
      impact: 'Impact, sans-serif',
      oswald: 'Oswald, sans-serif',
      arial: 'Arial, Helvetica, sans-serif',
    };
    root.style.setProperty('--font-sans', fontMap[theme.fontFamily as keyof typeof fontMap] || fontMap.comic);
  }

  // Dynamic card/sidebar background based on font color with WCAG AA >= 4.5:1 guarantee
  // Use fallback to #111111 (near-black) if fontColor is missing - matches the white default background
  const effectiveFontColor =
    theme.fontColor && /^#[0-9A-Fa-f]{6}$/.test(theme.fontColor)
      ? theme.fontColor
      : '#111111';
  {
    const darkCardBg = '#1f2937';
    const lightCardBg = '#ffffff';
    const useDarkCard =
      getContrastRatio(effectiveFontColor, darkCardBg) >=
      getContrastRatio(effectiveFontColor, lightCardBg);

    const cardBgColor = useDarkCard ? darkCardBg : lightCardBg;
    const accessibleCardFg = ensureContrast(effectiveFontColor, cardBgColor, 4.5);

    const cardBgHsl = safeHexToHsl(cardBgColor, 'cardBgColor');
    const cardFgHsl = safeHexToHsl(accessibleCardFg, 'accessibleCardFg');

    const hasCustomNavBg = Boolean(theme.navBgColor && /^#[0-9A-Fa-f]{6}$/.test(theme.navBgColor));

    if (cardBgHsl) {
      root.style.setProperty('--card', `hsl(${cardBgHsl})`);
      root.style.setProperty('--popover', `hsl(${cardBgHsl})`);
      if (!hasCustomNavBg) {
        root.style.setProperty('--sidebar', `hsl(${cardBgHsl})`);
        root.style.setProperty('--sidebar-accent', `hsl(${cardBgHsl})`);
      }
    }

    if (cardFgHsl) {
      root.style.setProperty('--card-foreground', `hsl(${cardFgHsl})`);
      root.style.setProperty('--popover-foreground', `hsl(${cardFgHsl})`);
      root.style.setProperty('--foreground', `hsl(${cardFgHsl})`);
      if (!hasCustomNavBg) {
        root.style.setProperty('--sidebar-foreground', `hsl(${cardFgHsl})`);
        root.style.setProperty('--sidebar-accent-foreground', `hsl(${cardFgHsl})`);
      }
    }

    // Set muted/accent backgrounds and crisp borders with >= 4.5:1 foreground contrast
    const mutedBgColor = useDarkCard ? '#374151' : '#f3f4f6';
    const mutedBgHsl = safeHexToHsl(mutedBgColor, 'mutedBgColor');
    if (mutedBgHsl) {
      root.style.setProperty('--muted', `hsl(${mutedBgHsl})`);
      root.style.setProperty('--accent', `hsl(${mutedBgHsl})`);
    }

    const accessibleMutedFg = ensureContrast(effectiveFontColor, mutedBgColor, 4.5);
    const mutedFgHsl = safeHexToHsl(accessibleMutedFg, 'mutedFontColor');
    if (mutedFgHsl) {
      root.style.setProperty('--muted-foreground', `hsl(${mutedFgHsl})`);
      root.style.setProperty('--accent-foreground', `hsl(${mutedFgHsl})`);
    }

    const borderColor = useDarkCard ? '#4b5563' : '#d1d5db';
    const borderHsl = safeHexToHsl(borderColor, 'borderColor');
    if (borderHsl) {
      root.style.setProperty('--border', `hsl(${borderHsl})`);
      root.style.setProperty('--input', `hsl(${borderHsl})`);
    }
  }

  // Apply background customization
  // Clear only properties owned by Glitter when leaving it. Do not change the
  // viewport, safe-area styling, navigation, or existing background modes.
  if (theme.backgroundType !== "glitter" && root.dataset.glitterBackground === "true") {
    delete root.dataset.glitterBackground;
    for (const property of ["background-color", "background-image", "background-size", "background-repeat", "background-position"]) {
      root.style.removeProperty(property);
    }
  }
  if (theme.backgroundType && theme.backgroundType === 'solid' && theme.backgroundColor) {
    const bgHsl = safeHexToHsl(theme.backgroundColor, 'backgroundColor');
    if (bgHsl) {
      root.style.setProperty('--background', `hsl(${bgHsl})`);
    }
    root.style.removeProperty('background-image');
  } else if (theme.backgroundType === "glitter") {
    const glitter = getGlitterBackground(theme.backgroundColor);
    // The body and app shells use bg-background. Let them reveal the root's
    // texture rather than covering it with an opaque solid color.
    root.style.setProperty("--background", "transparent");
    root.dataset.glitterBackground = "true";
    root.style.setProperty("background-color", glitter.backgroundColor);
    root.style.setProperty("background-image", glitter.backgroundImage);
    root.style.setProperty("background-size", glitter.backgroundSize);
    root.style.setProperty("background-repeat", glitter.backgroundRepeat);
    root.style.setProperty("background-position", glitter.backgroundPosition);
    root.style.removeProperty("background-attachment");
  } else if (theme.backgroundType === 'gradient' && theme.backgroundGradientStart && theme.backgroundGradientEnd) {
    const startHsl = safeHexToHsl(theme.backgroundGradientStart, 'backgroundGradientStart');
    const endHsl = safeHexToHsl(theme.backgroundGradientEnd, 'backgroundGradientEnd');
    if (startHsl && endHsl) {
      root.style.setProperty('--background', `linear-gradient(135deg, hsl(${startHsl}), hsl(${endHsl}))`);
      root.style.setProperty('background-image', `linear-gradient(135deg, hsl(${startHsl}), hsl(${endHsl}))`);
    }
  } else if (theme.backgroundType === 'image' && theme.backgroundImageUrl) {
    const fit = theme.backgroundImageFit || 'cover';
    const resolvedUrl = resolveAssetUrl(theme.backgroundImageUrl) || theme.backgroundImageUrl;
    // Match the texture mode: opaque app shells must reveal the root image.
    root.style.setProperty('--background', 'transparent');
    root.style.setProperty('background-color', theme.backgroundColor || '#ffffff');
    root.style.setProperty('background-image', `url("${resolvedUrl}")`);
    if (fit === 'tile') {
      root.style.setProperty('background-size', 'auto');
      root.style.setProperty('background-repeat', 'repeat');
      root.style.setProperty('background-position', 'top left');
    } else if (fit === 'contain') {
      root.style.setProperty('background-size', 'contain');
      root.style.setProperty('background-repeat', 'no-repeat');
      root.style.setProperty('background-position', 'center center');
    } else {
      // cover (default)
      root.style.setProperty('background-size', 'cover');
      root.style.setProperty('background-repeat', 'no-repeat');
      root.style.setProperty('background-position', 'center center');
    }
    root.style.setProperty('background-attachment', 'fixed');
  } else if (theme.backgroundType === 'pattern' && theme.backgroundPattern) {
    // Apply pattern backgrounds
    const primaryHsl = theme.primaryColor ? safeHexToHsl(theme.primaryColor, 'primaryColor-pattern') : null;
    const primaryHslStr = primaryHsl || '328, 100%, 54%';
    
    // Safe hex for SVG patterns - validate and strip # or use default
    const svgFillHex = (theme.primaryColor && /^#[0-9A-Fa-f]{6}$/.test(theme.primaryColor)) 
      ? theme.primaryColor.replace('#', '') 
      : 'FF1493';
    
    const patterns = {
      dots: `radial-gradient(circle, hsl(${primaryHslStr}) 1px, transparent 1px)`,
      lines: `linear-gradient(45deg, hsl(${primaryHslStr}) 1px, transparent 1px)`,
      waves: `url("data:image/svg+xml,%3Csvg width='40' height='40' viewBox='0 0 40 40' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M20 20c0-11 9-20 20-20s20 9 20 20-9 20-20 20-20-9-20-20z' fill='%23${svgFillHex}' opacity='0.1'/%3E%3C/svg%3E")`,
      geometric: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23${svgFillHex}' opacity='0.1'%3E%3Cpath d='M30 30l15-15v30z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`
    };
    root.style.setProperty('background-image', patterns[theme.backgroundPattern as keyof typeof patterns] || patterns.dots);
    root.style.setProperty('background-size', theme.backgroundPattern === 'dots' ? '20px 20px' : '40px 40px');
  }
};

export function useTheme() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const hasAppliedCachedTheme = useRef(false);
  
  // Apply cached theme IMMEDIATELY on first render (before API call completes)
  // This prevents the flash of default dark theme on hard refresh
  useEffect(() => {
    if (!hasAppliedCachedTheme.current) {
      const cachedTheme = getCachedTheme();
      if (cachedTheme) {
        console.log('[Theme] Applying cached theme immediately');
        applyTheme(cachedTheme);
      }
      hasAppliedCachedTheme.current = true;
    }
  }, []);
  
  const { data: theme, isLoading } = useQuery({
    queryKey: ["/api/user/theme"],
    enabled: isAuthenticated && !authLoading, // Only fetch when authenticated
    retry: false,
    staleTime: 30 * 60 * 1000, // Consider stale after 30 minutes
    gcTime: 60 * 60 * 1000,   // Keep in memory for 1 hour
    refetchOnWindowFocus: true, // Sync theme when app comes to foreground
    refetchOnMount: true,       // Always check for theme changes on session start
    refetchInterval: false,
    refetchOnReconnect: true,   // Sync theme after reconnecting
  });

  // Apply theme from API and cache it for future hard refreshes
  useEffect(() => {
    if (theme) {
      console.log('[Theme] Applying theme from API and caching');
      applySavedTheme(theme);
    }
  }, [theme]);

  return {
    theme,
    isLoading,
    applyTheme,
  };
}