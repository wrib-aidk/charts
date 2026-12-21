// zrender can't read oklch; paint onto a canvas and read back as rgba (evilcharts normalizeColor)
export function themeColors(host: HTMLElement) {
  const probe = host.appendChild(document.createElement("span"))
  probe.hidden = true
  const ctx = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })!
  const read = (className: string) => {
    probe.className = className
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = getComputedStyle(probe).color
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`
  }
  const colors = {
    muted: read("text-muted-foreground"),
    border: read("text-border"),
    fg: read("text-foreground"),
    bg: read("text-popover"),
    surface: read("text-background"),
  }
  probe.remove()
  return colors
}
