export function Spinner({ size }: { size: 20 | 40 }) {
  return (
    <svg
      aria-hidden="true"
      data-ui="spinner"
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      strokeWidth="3"
    >
      <circle cx="20" cy="20" r="18.5" stroke="var(--border)" />
      <path
        d="M20 1.5 A18.5 18.5 0 0 1 38.5 20"
        stroke="var(--focus)"
        strokeLinecap="round"
      />
    </svg>
  );
}
