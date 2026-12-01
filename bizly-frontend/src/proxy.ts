import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

// The API sets this HttpOnly cookie at login. Its presence only decides where to send the visitor;
// whether the session is still valid is checked by the API on every call.
const SESSION_COOKIE = "bizly_session"

export function proxy(request: NextRequest) {
    const hasSession = request.cookies.has(SESSION_COOKIE)
    const { pathname } = request.nextUrl

    if (hasSession && pathname === "/") {
        return NextResponse.redirect(new URL("/dashboard", request.url))
    }

    if (!hasSession && pathname.startsWith("/dashboard")) {
        return NextResponse.redirect(new URL("/", request.url))
    }

    return NextResponse.next()
}

export const config = {
    matcher: ["/", "/dashboard/:path*"],
}
