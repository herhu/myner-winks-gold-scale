interface NuggetIconProps {
  size?: number;
}

/**
 * Hand-inked MYNER gold nugget icon so gold currency renders identically
 * across macOS, Windows, iOS, and Linux (never falling back to grey emoji).
 */
export function NuggetIcon({ size = 16 }: NuggetIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: '-0.16em', flexShrink: 0 }}
    >
      <path
        d="M5.5 7.5L11.5 3.5L18.5 6.5L21 13.5L16.5 19.5L8 20L3.5 14.5L5.5 7.5Z"
        fill="#FFD447"
        stroke="#1F1A17"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M11.5 3.5L14.5 10.5L21 13.5" stroke="#D98A16" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M7.5 9.2L10.8 7.4" stroke="#FFFBEB" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
