// Bizly wordmark: the name over a highlighter stroke that ends in a check ("time booked").
// Size follows the font size of the parent (className text-xl, text-2xl...).
export default function Logo({ className = "" }: { className?: string }) {
    return (
        <span className={`inline-flex items-end font-display font-extrabold leading-none tracking-tight text-ink ${className}`}>
            <span className="relative">
                <span aria-hidden="true" className="absolute -bottom-[0.2em] left-[0.02em] right-0 h-[0.2em] -rotate-2 rounded-full bg-highlight" />
                <span className="relative">Bizly</span>
            </span>
            <svg aria-hidden="true" viewBox="0 0 24 20" className="-mb-[0.32em] -ml-[0.06em] h-[0.6em] w-[0.7em] text-primary">
                <path d="M3 11.5 9 17 21 3" fill="none" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </span>
    )
}
