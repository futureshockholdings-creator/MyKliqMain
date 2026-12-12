/**
 * Utility functions for dynamic text color adaptation based on background colors
 */

/**
 * Convert hex color to RGB values
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

/**
 * Convert RGB (0-255) to hex string
 */
function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Convert RGB (0-255) to HSL (h: 0-360, s: 0-1, l: 0-1)
 */
function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h, s, l };
}

/**
 * Convert HSL (h: 0-360, s: 0-1, l: 0-1) to RGB (0-255)
 */
function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0, g1 = 0, b1 = 0;

  if (h < 60) {
    r1 = c; g1 = x; b1 = 0;
  } else if (h < 120) {
    r1 = x; g1 = c; b1 = 0;
  } else if (h < 180) {
    r1 = 0; g1 = c; b1 = x;
  } else if (h < 240) {
    r1 = 0; g1 = x; b1 = c;
  } else if (h < 300) {
    r1 = x; g1 = 0; b1 = c;
  } else {
    r1 = c; g1 = 0; b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

/**
 * Calculate relative luminance of an RGB color per WCAG 2.1
 */
function getLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map(c => {
    c = c / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

/**
 * Calculate WCAG 2.1 contrast ratio between two hex colors (1 to 21)
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const rgbA = hexToRgb(hexA);
  const rgbB = hexToRgb(hexB);
  if (!rgbA || !rgbB) return 1;

  const lumA = getLuminance(rgbA.r, rgbA.g, rgbA.b);
  const lumB = getLuminance(rgbB.r, rgbB.g, rgbB.b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Adjust a foreground hex color's lightness (preserving hue) until it meets
 * at least `minRatio` (default 4.5:1 WCAG AA) against `bgHex`.
 */
export function ensureContrast(
  fgHex: string,
  bgHex: string,
  minRatio: number = 4.5
): string {
  const fgRgb = hexToRgb(fgHex);
  const bgRgb = hexToRgb(bgHex);
  if (!fgRgb || !bgRgb) {
    return getAccessibleForeground(bgHex);
  }

  if (getContrastRatio(fgHex, bgHex) >= minRatio) {
    return fgHex;
  }

  const { h, s, l } = rgbToHsl(fgRgb.r, fgRgb.g, fgRgb.b);
  const bgLum = getLuminance(bgRgb.r, bgRgb.g, bgRgb.b);
  // Move lighter on dark backgrounds, darker on light backgrounds
  const lighten = bgLum < 0.179;

  let low = lighten ? l : 0;
  let high = lighten ? 1 : l;
  let bestHex = lighten ? '#ffffff' : '#000000';

  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    const candidateRgb = hslToRgb(h, s, mid);
    const candidateHex = rgbToHex(candidateRgb.r, candidateRgb.g, candidateRgb.b);
    const ratio = getContrastRatio(candidateHex, bgHex);

    if (ratio >= minRatio) {
      bestHex = candidateHex;
      if (lighten) {
        high = mid; // try staying closer to original lightness
      } else {
        low = mid;
      }
    } else {
      if (lighten) {
        low = mid;
      } else {
        high = mid;
      }
    }
  }

  if (getContrastRatio(bestHex, bgHex) >= minRatio) {
    return bestHex;
  }
  return getAccessibleForeground(bgHex);
}

/**
 * Determine if a color is dark (closer to black)
 * Uses WCAG relative luminance threshold for better accessibility
 */
function isDarkColor(color: string): boolean {
  // Handle hex colors
  if (color.startsWith('#')) {
    const rgb = hexToRgb(color);
    if (!rgb) return false;
    
    const luminance = getLuminance(rgb.r, rgb.g, rgb.b);
    // WCAG threshold: 0.179 ensures proper contrast for text
    return luminance < 0.179;
  }
  
  // Handle RGB/RGBA colors
  const rgbMatch = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1]);
    const g = parseInt(rgbMatch[2]);
    const b = parseInt(rgbMatch[3]);
    
    const luminance = getLuminance(r, g, b);
    return luminance < 0.179;
  }
  
  // Handle named colors - assume common dark colors
  const darkColors = [
    'black', 'darkblue', 'darkgreen', 'darkred', 'darkgray', 'darkgrey',
    'maroon', 'navy', 'olive', 'purple', 'teal', 'dimgray', 'dimgrey'
  ];
  
  return darkColors.includes(color.toLowerCase());
}

/**
 * Get appropriate text color based on background color
 * Ensures WCAG AA compliance (4.5:1 contrast ratio for normal text)
 */
export function getTextColorForBackground(backgroundColor: string): string {
  if (isDarkColor(backgroundColor)) {
    return '#ffffff'; // White text for dark backgrounds
  }
  return '#000000'; // Pure black text for light backgrounds to guarantee WCAG AA compliance
}

/**
 * Get accessible foreground color with custom threshold
 * @param backgroundColor - The background color in hex format
 * @param options - Options for customizing the foreground color selection
 * @returns Hex color string for foreground that ensures readability
 */
export function getAccessibleForeground(
  backgroundColor: string,
  options: { threshold?: number; lightColor?: string; darkColor?: string } = {}
): string {
  const { lightColor = '#ffffff', darkColor = '#000000' } = options;
  
  const rgb = hexToRgb(backgroundColor);
  if (!rgb) return darkColor;

  const lightRatio = getContrastRatio(lightColor, backgroundColor);
  const darkRatio = getContrastRatio(darkColor, backgroundColor);
  return lightRatio >= darkRatio ? lightColor : darkColor;
}

/**
 * Get appropriate text color class for Tailwind based on background color
 */
export function getTextColorClassForBackground(backgroundColor: string): string {
  if (isDarkColor(backgroundColor)) {
    return 'text-white'; // White text for dark backgrounds
  }
  return 'text-black'; // Black text for light backgrounds
}

/**
 * Check if background is approximately black
 */
export function isBlackBackground(backgroundColor: string): boolean {
  // Handle hex colors
  if (backgroundColor.startsWith('#')) {
    const rgb = hexToRgb(backgroundColor);
    if (!rgb) return false;
    
    // Consider black if all RGB values are very low
    return rgb.r < 30 && rgb.g < 30 && rgb.b < 30;
  }
  
  // Handle RGB/RGBA colors
  const rgbMatch = backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1]);
    const g = parseInt(rgbMatch[2]);
    const b = parseInt(rgbMatch[3]);
    
    return r < 30 && g < 30 && b < 30;
  }
  
  // Handle named colors
  return backgroundColor.toLowerCase() === 'black';
}