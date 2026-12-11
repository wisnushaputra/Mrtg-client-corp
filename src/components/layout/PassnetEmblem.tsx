interface PassnetEmblemProps {
  size?: number;
  className?: string;
}

export function PassnetEmblem({
  size = 32,
  className = "",
}: PassnetEmblemProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="2" width="28" height="28" rx="6" fill="#FFFFFF" stroke="#D7E0EC" strokeWidth="1.5" />
      <path d="M8 22V10H15.5C18.5 10 20.5 11.7 20.5 14.3C20.5 16.9 18.5 18.6 15.5 18.6H11.5V22H8Z" fill="#2E65B7" />
      <rect x="11.5" y="12.8" width="3.8" height="3" rx="0.8" fill="#FFFFFF" />
      <path d="M18.5 22L24 10H26.5L21 22H18.5Z" fill="#B83B5E" />
      <circle cx="24" cy="20.5" r="2" fill="#B83B5E" />
    </svg>
  );
}
