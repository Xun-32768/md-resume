export const MAX_PHOTO_SIZE_MB = 2
export const MAX_PHOTO_SIZE_BYTES = MAX_PHOTO_SIZE_MB * 1024 * 1024
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/**
 * Validate uploaded image type & size (<= 2MB), then compress gently for crisp A4 rendering
 * while keeping localStorage usage small.
 */
export async function processUploadedPhoto(file: File): Promise<string> {
  if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
    throw new Error('仅支持上传 JPG、PNG 或 WebP 格式的图片。')
  }

  if (file.size > MAX_PHOTO_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2)
    throw new Error(`图片大小不能超过 ${MAX_PHOTO_SIZE_MB}MB（当前 ${sizeMb}MB），请压缩后再上传。`)
  }

  const rawDataUrl = await readFileAsDataUrl(file)

  // Optimize dimensions to max 600px on longest side to keep localStorage lightweight
  try {
    return await resizeImageDataUrl(rawDataUrl, file.type, 600)
  } catch {
    return rawDataUrl
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('读取图片失败，请重试。'))
      }
    }
    reader.onerror = () => reject(new Error('读取图片失败，请重试。'))
    reader.readAsDataURL(file)
  })
}

function resizeImageDataUrl(dataUrl: string, mimeType: string, maxSide: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img
      if (w <= maxSide && h <= maxSide) {
        resolve(dataUrl)
        return
      }
      const scale = maxSide / Math.max(w, h)
      const targetW = Math.round(w * scale)
      const targetH = Math.round(h * scale)

      const canvas = document.createElement('canvas')
      canvas.width = targetW
      canvas.height = targetH
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(dataUrl)
        return
      }
      ctx.drawImage(img, 0, 0, targetW, targetH)
      const outType = mimeType === 'image/png' ? 'image/png' : 'image/jpeg'
      resolve(canvas.toDataURL(outType, 0.88))
    }
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = dataUrl
  })
}
