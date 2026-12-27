/** A note: one tab with a square corner, the shape that marks a part on the page. */
export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg class="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M11 3h11a7 7 0 017 7v11a7 7 0 01-7 7H4V10a7 7 0 017-7z" fill="#2b62e3" />
      <path d="M10.5 12.5h12M10.5 18.5h7" stroke="#fff" stroke-width="2.6" stroke-linecap="round" />
    </svg>
  );
}
