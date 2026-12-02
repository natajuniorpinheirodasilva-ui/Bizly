'use client'

import { useRef } from "react"

/**
 * Drag-down-to-close for bottom sheets on phones. Put `sheetRef` on the sheet and spread `dragProps` on the
 * parts that can be grabbed (the handle bar, the header) so scrolling the content still works.
 * Closing this way is the same as "Cancel": nothing is saved.
 */
export function useSheetDrag(onClose: () => void) {
    const sheetRef = useRef<HTMLDivElement>(null)
    const start = useRef<{ y: number; t: number } | null>(null)
    const dy = useRef(0)

    const setY = (y: number, animate: boolean) => {
        const el = sheetRef.current
        if (!el) return
        el.style.transition = animate ? "transform 200ms ease-out" : "none"
        el.style.transform = y ? `translateY(${y}px)` : ""
    }

    const dragProps = {
        onTouchStart: (e: React.TouchEvent) => {
            start.current = { y: e.touches[0].clientY, t: Date.now() }
            dy.current = 0
        },
        onTouchMove: (e: React.TouchEvent) => {
            if (!start.current) return
            dy.current = Math.max(0, e.touches[0].clientY - start.current.y) // only downwards
            setY(dy.current, false)
        },
        onTouchEnd: () => {
            if (!start.current) return
            const speed = dy.current / Math.max(1, Date.now() - start.current.t) // px per ms
            start.current = null
            if (dy.current > 120 || speed > 0.6) {
                setY(window.innerHeight, true)
                setTimeout(onClose, 180)
            } else {
                setY(0, true)
            }
        },
    }

    return { sheetRef, dragProps }
}

/** The small bar that shows the sheet can be dragged down (phones only). */
export function SheetHandle(props: React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div {...props} className="flex touch-none justify-center pt-3 pb-1 sm:hidden" aria-hidden="true">
            <span className="h-1.5 w-10 rounded-full bg-border-strong" />
        </div>
    )
}
