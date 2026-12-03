export const PIXEL_ATTR = 'data-mailpulse-pixel'

export function buildTrackingPixel(pixelUrl) {
  const img = document.createElement('img')
  img.src = pixelUrl
  img.width = 1
  img.height = 1
  img.alt = ''
  img.setAttribute('aria-hidden', 'true')
  img.setAttribute(PIXEL_ATTR, '1')
  img.style.cssText = 'display:block;width:1px;height:1px;border:0;opacity:0;'
  return img
}

export function hasPixel(body) {
  return !!body?.querySelector(`img[${PIXEL_ATTR}]`)
}

/** Appends the pixel to the end of the compose editor without touching existing content. */
export function injectPixel(body, pixelUrl) {
  if (!body || hasPixel(body)) return false
  body.appendChild(buildTrackingPixel(pixelUrl))
  return true
}
