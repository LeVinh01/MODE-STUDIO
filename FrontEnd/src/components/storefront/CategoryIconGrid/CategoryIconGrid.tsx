import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { categoryService } from '@/services/api/categoryService'
import { HOME_CONFIG, type CategoryGridSectionConfig, type HomeGender } from '@/config/homeSections'
import styles from './CategoryIconGrid.module.scss'

export interface CategoryIconGridProps {
  config: CategoryGridSectionConfig
  gender?: HomeGender
}

interface DisplayCategoryItem {
  name: string
  slug: string
  imageUrl?: string | null
}

export const CategoryIconGrid = ({ config, gender = 'women' }: CategoryIconGridProps) => {
  const [categories, setCategories] = useState<DisplayCategoryItem[]>([])
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({})
  const [isLoading, setIsLoading] = useState(true)
  const [prevGender, setPrevGender] = useState(gender)

  if (prevGender !== gender) {
    setPrevGender(gender)
    setCategories([])
    setImageErrors({})
    setIsLoading(true)
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    const loadLeafCategories = async () => {
      try {
        const rootCategories = await categoryService.getCategories(signal)
        const hiddenSet = new Set(HOME_CONFIG.hiddenCategorySlugs || [])

        // 1. Lọc theo giới tính:
        // - Nữ: các danh mục lá thuộc women + danh mục gốc cũ jackets-blazers, dresses
        // - Nam: các danh mục lá thuộc men
        const leafCandidates: DisplayCategoryItem[] = []
        const seenSlugs = new Set<string>()

        const addCandidate = (item: {
          name: string
          slug: string
          imageUrl?: string | null
        }) => {
          if (hiddenSet.has(item.slug) || seenSlugs.has(item.slug)) return
          seenSlugs.add(item.slug)
          leafCandidates.push({
            name: item.name,
            slug: item.slug,
            imageUrl: item.imageUrl || null,
          })
        }

        rootCategories.forEach((cat) => {
          if (gender === 'women') {
            if (cat.slug === 'women') {
              (cat.children || []).forEach(addCandidate)
            } else if (cat.slug === 'jackets-blazers' || cat.slug === 'dresses') {
              // Legacy root category nếu có
              addCandidate(cat)
            }
          } else if (gender === 'men') {
            if (cat.slug === 'men') {
              (cat.children || []).forEach(addCandidate)
            }
          }
        })

        if (!signal.aborted) {
          setCategories(leafCandidates)
          setIsLoading(false)
        }
      } catch {
        if (!signal.aborted) {
          setIsLoading(false)
        }
      }
    }

    loadLeafCategories()

    return () => {
      controller.abort()
    }
  }, [gender])

  const handleImageError = (slug: string) => {
    setImageErrors((prev) => ({ ...prev, [slug]: true }))
  }

  if (!isLoading && categories.length === 0) {
    return null
  }

  return (
    <section
      className={styles.section}
      aria-labelledby="category-grid-heading"
      data-header-theme="light"
    >
      <div className={styles.wrapper}>
        <h2 id="category-grid-heading" className={styles.heading}>
          {config.title}
        </h2>

        <div className={styles.grid}>
          {isLoading
            ? Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className={styles.cell}>
                  <div className={styles.iconBox}>
                    <div className={styles.skeletonIcon} />
                  </div>
                  <span className={styles.caption}>...</span>
                </div>
              ))
            : categories.map((cat, index) => {
                const finalImageSrc = cat.imageUrl || null
                const hasError = imageErrors[cat.slug]
                const initial = cat.name.trim().charAt(0).toUpperCase()

                return (
                  <Link
                    key={cat.slug}
                    to={`/products?category=${cat.slug}`}
                    className={styles.cell}
                  >
                    <div className={styles.iconBox}>
                      {finalImageSrc && !hasError ? (
                        <img
                          src={finalImageSrc}
                          alt={cat.name}
                          className={styles.iconImage}
                          onError={() => handleImageError(cat.slug)}
                          loading="lazy"
                        />
                      ) : (
                        <div
                          className={styles.initialFallback}
                          aria-hidden="true"
                          data-index={index}
                        >
                          {initial}
                        </div>
                      )}
                    </div>
                    <span className={styles.caption}>{cat.name}</span>
                  </Link>
                )
              })}
        </div>

        <div className={styles.ctaWrapper}>
          <Link to={config.ctaHref} className={styles.pillButton}>
            {config.ctaLabel}
          </Link>
        </div>
      </div>
    </section>
  )
}

export default CategoryIconGrid
