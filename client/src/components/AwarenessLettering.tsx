import { useId } from "react";

interface RingText {
  text: string;
  startOffset: string;
  textLength: string;
}

/** Borders with lettering, keyed by border name. */
export const AWARENESS_LETTERING: Record<string, { outline: string; fontSize: string; parts: RingText[] }> = {
  "HIV Awareness": {
    outline: "#7f1d1d",
    fontSize: "11",
    parts: [
      { text: "HIV Awareness", startOffset: "4%", textLength: "105" },
      { text: "HIV Awareness", startOffset: "54%", textLength: "105" },
    ],
  },
  // The longer name goes around the ring once.
  "Human Trafficking Prevention": {
    outline: "#1e3a8a",
    fontSize: "11",
    parts: [{ text: "Human Trafficking Prevention", startOffset: "3%", textLength: "232" }],
  },
};

/** Lettering lives inside the rotating decoration, never around the photo. */
export function AwarenessLettering({ borderName }: { borderName: string }) {
  const pathId = `awareness-${useId().replace(/:/g, "")}`;
  const { outline, fontSize, parts } = AWARENESS_LETTERING[borderName];

  return (
    <svg
      viewBox="0 0 100 100"
      className="absolute inset-0 h-full w-full pointer-events-none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <path
          id={pathId}
          d="M 50,10 A 40,40 0 1,1 50,90 A 40,40 0 1,1 50,10"
        />
      </defs>
      <text
        fill="white"
        stroke={outline}
        strokeWidth="0.45"
        paintOrder="stroke"
        fontFamily="Arial, sans-serif"
        fontSize={fontSize}
        fontWeight="900"
        letterSpacing="0.7"
      >
        {parts.map((part, index) => (
          <textPath key={index} href={`#${pathId}`} startOffset={part.startOffset} textLength={part.textLength} lengthAdjust="spacing">
            {part.text}
          </textPath>
        ))}
      </text>
    </svg>
  );
}
