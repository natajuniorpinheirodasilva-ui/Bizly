// Saves a fetch response as a file, using the name the API sent in Content-Disposition.
export async function downloadResponse(res: Response, fallbackName: string) {
    const disposition = res.headers.get("Content-Disposition") ?? ""
    const match = disposition.match(/filename="([^"]+)"/)
    const name = match?.[1] ?? fallbackName

    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement("a")
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
}
