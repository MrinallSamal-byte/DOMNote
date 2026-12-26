/** Two number tabs, one blue and one red: the same shape that marks a note on the page. */
export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg class="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M14 2h11a5 5 0 015 5v11a5 5 0 01-5 5H9V7a5 5 0 015-5z" fill="#e2452f" />
      <path
        d="M6.5 8h12a5 5 0 015 5v12a5 5 0 01-5 5h-17V13a5 5 0 015-5z"
        fill="#1f55d9"
        stroke="#fff"
        stroke-width="2.4"
      />
      <path d="M7.5 16h10M7.5 21.5h6.5" stroke="#fff" stroke-width="2.8" stroke-linecap="round" />
    </svg>
  );
}
