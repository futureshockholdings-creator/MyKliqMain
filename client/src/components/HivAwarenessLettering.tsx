import { useId } from "react";

/** Lettering lives inside the rotating decoration, never around the photo. */
export function HivAwarenessLettering() {
  const pathId = `hiv-awareness-${useId().replace(/:/g, "")}`;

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
        stroke="#7f1d1d"
        strokeWidth="0.45"
        paintOrder="stroke"
        fontFamily="Arial, sans-serif"
        fontSize="9.5"
        fontWeight="700"
        letterSpacing="0.7"
      >
        <textPath href={`#${pathId}`} startOffset="4%" textLength="105" lengthAdjust="spacing">
          HIV Awareness
        </textPath>
        <textPath href={`#${pathId}`} startOffset="54%" textLength="105" lengthAdjust="spacing">
          HIV Awareness
        </textPath>
      </text>
    </svg>
  );
}
