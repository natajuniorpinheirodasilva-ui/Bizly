// Calls the Go API through this site's own origin: Next rewrites /api/* to the API (next.config.ts).
// The session lives in an HttpOnly cookie set by the API: scripts here never see the token, and the
// browser sends the cookie by itself on same-origin requests.
export async function apiFetch(endpoint: string, options: RequestInit = {}) {
  const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`

  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  })

  // a dashboard call without a valid session (logged out, password changed elsewhere, removed from the team)
  if (response.status === 401 && typeof window !== "undefined" && window.location.pathname.startsWith("/dashboard")) {
    window.location.href = "/login"
  }

  return response
}

// Ends this device's session (the API clears the cookie). Best effort: the redirect happens anyway.
export async function logout() {
  await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {})
}
