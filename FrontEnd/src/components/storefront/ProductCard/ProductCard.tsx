import { useState, type HTMLAttributes, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { Heart } from 'lucide-react'
import type { Product } from '@/types/product'
import { Badge } from '@/components/common/Badge'
import { formatCurrency } from '@/utils/formatters'
import { cn } from '@/utils/cn'
import { isProductNew } from '@/services/api/mappers'
import { BRAND_NAME } from '@/config/brand'
import styles from './ProductCard.module.scss'

export interface ProductCardProps extends HTMLAttributes<HTMLElement> {
  product: Product
  isNew?: boolean
  isWishlisted?: boolean
  onWishlistToggle?: (productId: string) => void
  compact?: boolean
  hideBadges?: boolean
}

export const ProductCard = ({
  product,
  isNew,
  isWishlisted = false,
  onWishlistToggle,
  compact = false,
  hideBadges = false,
  className,
  ...props
}: ProductCardProps) => {
  // Giữ nguyên thứ tự lấy giá cũ: giá của biến thể (nếu có) rồi mới tới basePrice
  const primaryVariant = product.variants?.[0]
  const currentPrice = primaryVariant?.price ?? product.basePrice
  const originalPrice = primaryVariant?.originalPrice ?? product.compareAtPrice

  const discountPercent =
    originalPrice && originalPrice > currentPrice
      ? Math.round(((originalPrice - currentPrice) / originalPrice) * 100)
      : 0

  // Xác định trạng thái hết hàng: ưu tiên cờ inStock từ API, fallback về mock variants/isOutOfStock
  const isOutOfStock =
    product.inStock !== undefined
      ? !product.inStock
      : Boolean(product.isOutOfStock) ||
        (Boolean(product.variants?.length) &&
          product.variants!.every((v) => v.stock <= 0))

  // Xác định badge MỚI: ưu tiên prop isNew, sau đó là tính theo publishedAt, fallback về product.isNew
  const isNewProduct =
    isNew !== undefined
      ? isNew
      : product.publishedAt !== undefined
        ? isProductNew(product.publishedAt)
        : Boolean(product.isNew)

  // Danh sách chấm màu (Color swatches): ưu tiên product.colors (có imageUrl theo màu), fallback availableColors / variants
  const uniqueColors: Array<{ color: string; colorHex?: string; imageUrl?: string | null }> =
    product.colors && product.colors.length > 0
      ? product.colors.map((c) => ({
          color: c.name,
          colorHex: c.hex ?? undefined,
          imageUrl: c.imageUrl,
        }))
      : product.availableColors && product.availableColors.length > 0
        ? product.availableColors.map((c) => ({
            color: c.name,
            colorHex: c.hexCode,
            imageUrl: null,
          }))
        : product.variants?.reduce<
            Array<{ color: string; colorHex?: string; imageUrl?: string | null }>
          >(
            (acc, variant) => {
              if (!acc.some((c) => c.color === variant.color)) {
                acc.push({
                  color: variant.color,
                  colorHex: variant.colorHex,
                  imageUrl: variant.images?.[0] ?? null,
                })
              }
              return acc
            },
            [],
          ) ?? []

  const [selectedColorName, setSelectedColorName] = useState<string>(
    uniqueColors[0]?.color || '',
  )
  const [imageError, setImageError] = useState(false)

  const selectedColor =
    uniqueColors.find((c) => c.color === selectedColorName) ?? uniqueColors[0]

  // Nguồn ảnh: ưu tiên ảnh của màu đang chọn, sau đó mainImage, featuredImage, biến thể đầu tiên
  const imageSrc = !imageError
    ? selectedColor?.imageUrl ||
      product.mainImage?.url ||
      product.featuredImage ||
      primaryVariant?.images?.[0]
    : undefined

  const handleColorClick = (e: MouseEvent<HTMLButtonElement>, colorName: string) => {
    e.preventDefault()
    e.stopPropagation()
    setSelectedColorName(colorName)
    setImageError(false)
  }

  // Kiểm tra cờ tính năng Wishlist (mặc định tắt)
  const isWishlistEnabled = import.meta.env.VITE_ENABLE_WISHLIST === 'true'

  return (
    <article className={cn(styles.card, compact && styles.compact, className)} {...props}>
      {/* 1. Image Container (3:4 ratio) */}
      <div className={styles.imageContainer}>
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={product.mainImage?.altText || product.name}
            className={styles.image}
            loading="lazy"
            onError={() => setImageError(true)}
            width={300}
            height={400}
          />
        ) : (
          <div className={styles.imagePlaceholder} aria-hidden="true">
            <span className={styles.placeholderBrand}>{BRAND_NAME}</span>
            <span className={styles.placeholderLabel}>{product.category.name}</span>
          </div>
        )}

        {/* 2. Badges */}
        {!hideBadges && (
          <div className={styles.badgeGroup}>
            {isOutOfStock ? (
              <Badge variant="default" size="sm">
                HẾT HÀNG
              </Badge>
            ) : (
              <>
                {discountPercent > 0 && (
                  <Badge variant="error" size="sm">
                    -{discountPercent}%
                  </Badge>
                )}
                {isNewProduct && (
                  <Badge variant="luxury" size="sm">
                    MỚI
                  </Badge>
                )}
              </>
            )}
          </div>
        )}

        {/* 3. Wishlist button: independent button, overlay on top of image, NOT inside <a> */}
        {isWishlistEnabled && (
          <button
            type="button"
            onClick={() => onWishlistToggle?.(product.id)}
            className={cn(styles.wishlistButton, isWishlisted && styles.wishlistActive)}
            aria-label={
              isWishlisted
                ? `Bỏ yêu thích sản phẩm ${product.name}`
                : `Thêm ${product.name} vào danh sách yêu thích`
            }
            aria-pressed={isWishlisted}
          >
            <Heart size={18} className={styles.heartIcon} />
          </button>
        )}
      </div>

      {/* 4. Product Details */}
      <div className={styles.details}>
        {!compact && (
          <span className={styles.categoryName}>{product.category.name}</span>
        )}

        {/* Title is the only link, stretches over the whole card via ::after */}
        <h3 className={styles.title}>
          <Link to={`/products/${product.slug}`} className={styles.titleLink}>
            {product.name}
          </Link>
        </h3>

        {/* Pricing */}
        <div className={styles.priceRow}>
          <span className={styles.currentPrice}>{formatCurrency(currentPrice)}</span>
          {originalPrice && originalPrice > currentPrice && (
            <span className={styles.originalPrice}>
              {formatCurrency(originalPrice)}
            </span>
          )}
        </div>

        {/* Color swatches (Ẩn ở chế độ compact để thẻ gọn gàng) */}
        {!compact && uniqueColors.length > 0 && (
          <div className={styles.swatchList} role="group" aria-label="Màu sắc sẵn có">
            {uniqueColors.map((colorItem) => {
              const isSelected = colorItem.color === selectedColorName
              return (
                <button
                  key={colorItem.color}
                  type="button"
                  className={cn(styles.swatchDot, isSelected && styles.swatchDotSelected)}
                  style={{
                    backgroundColor: colorItem.colorHex || 'var(--color-taupe)',
                  }}
                  onClick={(e) => handleColorClick(e, colorItem.color)}
                  aria-label={colorItem.color}
                  aria-pressed={isSelected}
                  title={colorItem.color}
                />
              )
            })}
          </div>
        )}
      </div>
    </article>
  )
}

export default ProductCard
