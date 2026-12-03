// Bizly wordmark: round monoline lower-case letters drawn as SVG; the dot of the "i" is the highlighter
// yellow ("time booked"). Petrol on light, ink on dark. Size follows the parent's font size (text-xl, text-2xl...).
export default function Logo({ className = "" }: { className?: string }) {
    return (
        <span className={`inline-flex items-center leading-none ${className}`}>
            <svg role="img" aria-label="Bizly" viewBox="0 0 167 84" className="h-[1.75em] w-auto text-primary dark:text-ink">
                <g fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10 11V55" />
                    <circle cx="23" cy="42" r="13" />
                    <path d="M54 29V55M72 29H95L72 55H95M113 11V55" />
                    <path d="M131 29V42A13 13 0 0 0 157 42M157 29V64A13 13 0 0 1 144 77H138" />
                </g>
                <circle cx="54" cy="10" r="6.5" className="fill-[#ffd21f] dark:fill-highlight" />
            </svg>
        </span>
    )
}
