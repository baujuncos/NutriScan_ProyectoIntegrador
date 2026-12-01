interface SpinnerProps {
  /** Lado en px. */
  size?: number;
  className?: string;
  /** Texto para lectores de pantalla. Sin `label` el spinner es decorativo (el botón/región ya dice qué pasa). */
  label?: string;
}

/** Ruedita de carga. Hereda el color del texto (`currentColor`). */
export default function Spinner({ size = 16, className = '', label }: SpinnerProps) {
  return (
    <>
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={`animate-spin shrink-0 ${className}`}
      >
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
      </svg>
      {label ? <span className="sr-only">{label}</span> : null}
    </>
  );
}
