import type { ProductImage } from '@/types/product'

export interface ProductCoverLike {
  id?: string | number
  url: string
  altText?: string
  colorId?: number | null
}

function compareImageIds(aId: string, bId: string): number {
  const numA = Number(aId)
  const numB = Number(bId)
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB
  }
  return aId.localeCompare(bId)
}

/**
 * Sorts product images deterministically:
 * 1. isMain DESC (true first)
 * 2. sortOrder ASC
 * 3. id ASC
 */
export function sortProductImages(images: ProductImage[]): ProductImage[] {
  return [...images].sort((a, b) => {
    const aMain = a.isMain ? 1 : 0
    const bMain = b.isMain ? 1 : 0
    if (aMain !== bMain) {
      return bMain - aMain
    }

    const aOrder = a.sortOrder ?? 0
    const bOrder = b.sortOrder ?? 0
    if (aOrder !== bOrder) {
      return aOrder - bOrder
    }

    return compareImageIds(a.id, b.id)
  })
}

/**
 * Resolves the designated product cover image, preferring explicitCover if provided,
 * otherwise selecting deterministically (colorId == null first, then isMain DESC, sortOrder ASC, id ASC).
 */
export function getProductCoverImage(
  images: ProductImage[],
  explicitCover?: ProductCoverLike | null,
): ProductImage | null {
  if (explicitCover?.url) {
    return {
      id: explicitCover.id !== undefined ? String(explicitCover.id) : 'cover',
      url: explicitCover.url,
      altText: explicitCover.altText,
      isMain: true,
      colorId: explicitCover.colorId ?? null,
    }
  }

  if (!images || images.length === 0) {
    return null
  }

  const sorted = [...images].sort((a, b) => {
    const aNull = a.colorId == null ? 0 : 1
    const bNull = b.colorId == null ? 0 : 1
    if (aNull !== bNull) {
      return aNull - bNull
    }

    const aMain = a.isMain ? 1 : 0
    const bMain = b.isMain ? 1 : 0
    if (aMain !== bMain) {
      return bMain - aMain
    }

    const aOrder = a.sortOrder ?? 0
    const bOrder = b.sortOrder ?? 0
    if (aOrder !== bOrder) {
      return aOrder - bOrder
    }

    return compareImageIds(a.id, b.id)
  })

  return sorted[0] ?? null
}

/**
 * Returns the gallery images for a selected color:
 * - If selectedColorId is set and matching images exist: returns only those images, sorted deterministically.
 * - If selectedColorId is set and no matching images exist: falls back ONLY to the designated product cover
 *   (never images belonging to other colors).
 * - If selectedColorId is null/undefined: returns all images sorted deterministically (or [cover] if empty).
 */
export function getColorGalleryImages(
  images: ProductImage[],
  selectedColorId?: number | null,
  explicitCover?: ProductCoverLike | null,
): ProductImage[] {
  const safeImages = images ?? []

  if (selectedColorId !== undefined && selectedColorId !== null) {
    const colorSpecific = safeImages.filter(
      (img) => img.colorId === selectedColorId,
    )
    if (colorSpecific.length > 0) {
      return sortProductImages(colorSpecific)
    }

    const cover = getProductCoverImage(safeImages, explicitCover)
    return cover ? [cover] : []
  }

  if (safeImages.length > 0) {
    return sortProductImages(safeImages)
  }

  const cover = getProductCoverImage([], explicitCover)
  return cover ? [cover] : []
}
