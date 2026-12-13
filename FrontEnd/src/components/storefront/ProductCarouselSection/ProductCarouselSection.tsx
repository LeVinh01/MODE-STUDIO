import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { BRAND_NAME } from '@/config/brand'
import type { Product } from '@/types/product'
import { formatCurrency } from '@/utils/formatters'
import { cn } from '@/utils/cn'
import styles from './ProductCarouselSection.module.scss'

export interface ProductCarouselSectionProps {
  title: string
  products: Product[]
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
  badgeText?: string
  testId?: string
}

interface CarouselTileProps {
  product: Product
  badgeText?: string
}

const CarouselTile: React.FC<CarouselTileProps> = ({ product, badgeText }) => {
  const colorList =
    product.colors && product.colors.length > 0
      ? product.colors
      : product.availableColors?.map((c) => ({
          name: c.name,
          hex: c.hexCode,
          imageUrl: null,
        })) ?? []

  const initialImage = product.mainImage?.url || product.featuredImage || ''
  const [activeImage, setActiveImage] = useState<string>(initialImage)
  const [selectedColorName, setSelectedColorName] = useState<string>(
    colorList[0]?.name || '',
  )
  const [imageError, setImageError] = useState(false)

  const handleColorClick = (
    e: React.MouseEvent,
    color: { name: string; hex?: string | null; imageUrl?: string | null },
  ) => {
    e.preventDefault()
    e.stopPropagation()
    setSelectedColorName(color.name)
    if (color.imageUrl) {
      setActiveImage(color.imageUrl)
      setImageError(false)
    }
  }

  const isOutOfStock = product.inStock === false
  const hasDiscount = Boolean(
    product.compareAtPrice && product.compareAtPrice > product.basePrice,
  )

  const maxVisibleColors = 6
  const visibleColors = colorList.slice(0, maxVisibleColors)
  const remainingCount = colorList.length - maxVisibleColors

  return (
    <article className={styles.tile}>
      <div className={styles.imageContainer}>
        <Link
          to={`/products/${product.slug}`}
          className={styles.imageLink}
          aria-label={product.name}
        >
          {activeImage && !imageError ? (
            <img
              src={activeImage}
              alt={product.mainImage?.altText || product.name}
              className={styles.image}
              onError={() => setImageError(true)}
              loading="lazy"
            />
          ) : (
            <div className={styles.imagePlaceholder} aria-hidden="true">
              <span>{BRAND_NAME}</span>
            </div>
          )}
        </Link>

        {isOutOfStock ? (
          <span className={cn(styles.badgeOverlay, styles.outOfStockBadge)}>
            HẾT HÀNG
          </span>
        ) : (
          badgeText && <span className={styles.badgeOverlay}>{badgeText}</span>
        )}
      </div>

      {colorList.length > 0 && (
        <div
          className={styles.colorDots}
          role="group"
          aria-label="Màu sắc sản phẩm"
        >
          {visibleColors.map((color, idx) => {
            const isSelected = color.name === selectedColorName
            return (
              <button
                key={`${color.name}-${idx}`}
                type="button"
                className={cn(
                  styles.colorDot,
                  isSelected && styles.colorDotSelected,
                )}
                style={{ backgroundColor: color.hex || '#e0e0e0' }}
                onClick={(e) => handleColorClick(e, color)}
                aria-label={color.name}
                aria-pressed={isSelected}
                title={color.name}
              />
            )
          })}
          {remainingCount > 0 && (
            <span className={styles.remainingBadge}>+{remainingCount}</span>
          )}
        </div>
      )}

      <div className={styles.info}>
        <h3 className={styles.name}>
          <Link to={`/products/${product.slug}`} className={styles.nameLink}>
            {product.name}
          </Link>
        </h3>

        <div className={styles.priceContainer}>
          <span
            className={cn(styles.price, hasDiscount && styles.priceSale)}
          >
            {formatCurrency(product.basePrice)}
          </span>
          {hasDiscount && product.compareAtPrice && (
            <del className={styles.originalPrice}>
              {formatCurrency(product.compareAtPrice)}
            </del>
          )}
        </div>
      </div>
    </article>
  )
}

export const ProductCarouselSection: React.FC<ProductCarouselSectionProps> = ({
  title,
  products,
  isLoading = false,
  error = null,
  onRetry,
  badgeText,
  testId,
}) => {
  const [pageIndex, setPageIndex] = useState(0)

  if (!isLoading && !error && products.length === 0) {
    return null
  }

  const PAGE_SIZE = 4
  const pages: Product[][] = []
  for (let i = 0; i < products.length; i += PAGE_SIZE) {
    pages.push(products.slice(i, i + PAGE_SIZE))
  }
  const totalPages = Math.max(1, pages.length)
  const safePageIndex = Math.min(pageIndex, totalPages - 1)
  const showNav = !isLoading && !error && totalPages > 1

  const handlePrev = () => {
    setPageIndex((prev) => (prev > 0 ? prev - 1 : totalPages - 1))
  }

  const handleNext = () => {
    setPageIndex((prev) => (prev < totalPages - 1 ? prev + 1 : 0))
  }

  return (
    <section
      className={styles.section}
      aria-label={title}
      data-testid={testId}
    >
      <div className={styles.header}>
        <h2 className={styles.title}>{title}</h2>
        {showNav && (
          <div className={styles.navControls}>
            <button
              type="button"
              className={styles.navButton}
              onClick={handlePrev}
              aria-label={`Xem ${title} trước`}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className={styles.navButton}
              onClick={handleNext}
              aria-label={`Xem ${title} tiếp theo`}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>

      {error ? (
        <div className={styles.errorBox} role="alert">
          <span>{error}</span>
          {onRetry && (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Thử lại
            </Button>
          )}
        </div>
      ) : isLoading ? (
        <div className={styles.grid}>
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className={styles.skeletonTile} aria-hidden="true">
              <div className={styles.skeletonImage} />
              <div className={styles.skeletonText} />
              <div className={styles.skeletonPrice} />
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.slider}>
          <div
            className={styles.sliderTrack}
            style={{ transform: `translateX(-${safePageIndex * 100}%)` }}
          >
            {pages.map((pageItems, pIdx) => (
              <div key={pIdx} className={styles.grid}>
                {pageItems.map((product) => (
                  <CarouselTile
                    key={product.id}
                    product={product}
                    badgeText={badgeText}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export default ProductCarouselSection
