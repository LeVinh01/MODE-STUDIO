import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clock, Search, Trash2, X } from 'lucide-react'
import { productService } from '@/services/api/productService'
import { categoryService } from '@/services/api/categoryService'
import type { ProductCategory, ProductSuggestion } from '@/types/product'
import { useDialogA11y } from '@/hooks/useDialogA11y'
import { formatCurrency } from '@/utils/formatters'
import { BRAND_NAME } from '@/config/brand'
import { cn } from '@/utils/cn'
import styles from './HeaderSearchBar.module.scss'

const RECENT_SEARCHES_KEY = 'ombre_recent_searches'
const MAX_RECENT_SEARCHES = 8
const MAX_POPULAR_CATEGORIES = 8
const MAX_SUGGESTIONS = 6

export interface HeaderSearchBarProps {
  isMobileSearchOpen?: boolean
  onCloseMobileSearch?: () => void
}

type SearchPanelItem =
  | { type: 'category'; id: string; name: string; slug: string }
  | { type: 'recent'; id: string; query: string }
  | { type: 'product'; id: string; product: ProductSuggestion }
  | { type: 'view-all'; id: string; query: string }

function loadRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

function saveRecentSearch(query: string): string[] {
  const trimmed = query.trim()
  if (!trimmed) return loadRecentSearches()

  try {
    const current = loadRecentSearches()
    const filtered = current.filter(
      (item) => item.toLowerCase() !== trimmed.toLowerCase()
    )
    const next = [trimmed, ...filtered].slice(0, MAX_RECENT_SEARCHES)
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next))
    return next
  } catch {
    return loadRecentSearches()
  }
}

function clearRecentSearchesStorage(): void {
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY)
  } catch {
    // Ignore storage errors
  }
}

function extractPopularLeafCategories(tree: ProductCategory[]): ProductCategory[] {
  const leaves: ProductCategory[] = []
  const seen = new Set<string>()

  const walk = (nodes: ProductCategory[]) => {
    for (const node of nodes) {
      if (node.children && node.children.length > 0) {
        walk(node.children)
      } else if ((node.productsCount ?? 0) > 0 && !seen.has(node.slug)) {
        seen.add(node.slug)
        leaves.push(node)
      }
    }
  }

  walk(tree)

  return leaves
    .sort((a, b) => (b.productsCount ?? 0) - (a.productsCount ?? 0))
    .slice(0, MAX_POPULAR_CATEGORIES)
}

export const HeaderSearchBar: React.FC<HeaderSearchBarProps> = ({
  isMobileSearchOpen = false,
  onCloseMobileSearch,
}) => {
  const navigate = useNavigate()
  const location = useLocation()

  const [isDesktopPanelOpen, setIsDesktopPanelOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [suggestions, setSuggestions] = useState<ProductSuggestion[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches())
  const [popularCategories, setPopularCategories] = useState<ProductCategory[]>([])
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({})

  const isPanelOpen = isDesktopPanelOpen || isMobileSearchOpen

  const panelSurfaceRef = useRef<HTMLDivElement>(null)
  const panelInputRef = useRef<HTMLInputElement>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const handleClosePanel = useCallback(() => {
    setIsDesktopPanelOpen(false)
    setHighlightedIndex(-1)
    onCloseMobileSearch?.()
  }, [onCloseMobileSearch])

  useDialogA11y({
    isOpen: isPanelOpen,
    onClose: handleClosePanel,
    containerRef: panelSurfaceRef,
    initialFocusRef: panelInputRef,
  })

  // Close panel on route change
  const currentPath = location.pathname + location.search
  const [prevPath, setPrevPath] = useState(currentPath)
  if (prevPath !== currentPath) {
    setPrevPath(currentPath)
    setIsDesktopPanelOpen(false)
    setHighlightedIndex(-1)
  }

  // Load popular leaf categories (with products) once
  useEffect(() => {
    const controller = new AbortController()
    categoryService
      .getCategories(controller.signal)
      .then((tree) => {
        if (!controller.signal.aborted) {
          setPopularCategories(extractPopularLeafCategories(tree))
        }
      })
      .catch(() => {
        // Silently ignore if categories fail to load
      })

    return () => controller.abort()
  }, [])

  // Cleanup debounce timer & abort controller on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      abortControllerRef.current?.abort()
    }
  }, [])

  const trimmedQuery = searchTerm.trim()
  const isQueryActive = trimmedQuery.length >= 2

  const keyboardItems: SearchPanelItem[] = useMemo(() => {
    if (isQueryActive) {
      if (isLoading) return []
      const visibleSuggestions = suggestions.slice(0, MAX_SUGGESTIONS)
      const items: SearchPanelItem[] = visibleSuggestions.map((product) => ({
        type: 'product',
        id: `search-panel-product-${product.id}`,
        product,
      }))
      if (visibleSuggestions.length > 0) {
        items.push({
          type: 'view-all',
          id: 'search-panel-view-all',
          query: trimmedQuery,
        })
      }
      return items
    }

    const items: SearchPanelItem[] = popularCategories.map((cat) => ({
      type: 'category',
      id: `search-panel-category-${cat.slug}`,
      name: cat.name,
      slug: cat.slug,
    }))
    recentSearches.forEach((query, idx) => {
      items.push({
        type: 'recent',
        id: `search-panel-recent-${idx}`,
        query,
      })
    })
    return items
  }, [isQueryActive, isLoading, suggestions, trimmedQuery, popularCategories, recentSearches])

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setSearchTerm(val)

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    const trimmed = val.trim()
    setHighlightedIndex(-1)

    if (trimmed.length < 2) {
      abortControllerRef.current?.abort()
      setSuggestions([])
      setIsLoading(false)
      return
    }

    setIsLoading(true)

    debounceTimerRef.current = setTimeout(async () => {
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      try {
        const results = await productService.getSuggestions(trimmed, controller.signal)
        if (!controller.signal.aborted) {
          setSuggestions(results.slice(0, MAX_SUGGESTIONS))
          setIsLoading(false)
          setHighlightedIndex(-1)
        }
      } catch (err: unknown) {
        if (!controller.signal.aborted) {
          const isAbort =
            (err as { name?: string })?.name === 'CanceledError' ||
            (err as { name?: string })?.name === 'AbortError'
          if (!isAbort) {
            setSuggestions([])
            setIsLoading(false)
          }
        }
      }
    }, 300)
  }

  const cleanupTimersAndClose = () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    abortControllerRef.current?.abort()
    handleClosePanel()
  }

  const submitQueryNavigation = (queryText: string) => {
    const trimmed = queryText.trim()
    if (!trimmed) return
    setRecentSearches(saveRecentSearch(trimmed))
    setSearchTerm(trimmed)
    cleanupTimersAndClose()
    navigate(`/search?q=${encodeURIComponent(trimmed)}`)
  }

  const navigateToSearchPage = () => {
    cleanupTimersAndClose()
    navigate('/search')
  }

  const handleSelectItem = (item: SearchPanelItem) => {
    if (item.type === 'product') {
      cleanupTimersAndClose()
      navigate(`/products/${item.product.slug}`)
      return
    }
    if (item.type === 'category') {
      cleanupTimersAndClose()
      navigate(`/products?category=${encodeURIComponent(item.slug)}`)
      return
    }
    if (item.type === 'recent' || item.type === 'view-all') {
      submitQueryNavigation(item.query)
    }
  }

  const handlePanelKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (keyboardItems.length > 0) {
        setHighlightedIndex((prev) => (prev < keyboardItems.length - 1 ? prev + 1 : 0))
      }
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (keyboardItems.length > 0) {
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : keyboardItems.length - 1))
      }
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      if (highlightedIndex >= 0 && keyboardItems[highlightedIndex]) {
        handleSelectItem(keyboardItems[highlightedIndex])
      } else if (trimmedQuery.length > 0) {
        submitQueryNavigation(trimmedQuery)
      } else {
        navigateToSearchPage()
      }
      return
    }

    if (e.key === 'Escape') {
      e.preventDefault()
      handleClosePanel()
    }
  }

  const handleClearInput = () => {
    setSearchTerm('')
    setSuggestions([])
    setIsLoading(false)
    setHighlightedIndex(-1)
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    abortControllerRef.current?.abort()
    panelInputRef.current?.focus()
  }

  const handleClearRecent = () => {
    clearRecentSearchesStorage()
    setRecentSearches([])
    setHighlightedIndex(-1)
  }

  const handleOpenPanelFromHeader = () => {
    setRecentSearches(loadRecentSearches())
    setIsDesktopPanelOpen(true)
  }

  const activeDescendantId =
    highlightedIndex >= 0 && keyboardItems[highlightedIndex]
      ? keyboardItems[highlightedIndex].id
      : undefined

  const visibleSuggestions = suggestions.slice(0, MAX_SUGGESTIONS)

  return (
    <>
      {/* Compact White Header Search Pill (Desktop) */}
      <div className={styles.headerPillWrapper}>
        <button
          type="button"
          onClick={handleOpenPanelFromHeader}
          className={styles.headerPillTrigger}
          aria-label="Mở tìm kiếm sản phẩm"
          aria-haspopup="dialog"
          aria-expanded={isPanelOpen}
        >
          <span className={styles.headerPillPlaceholder}>
            {searchTerm.trim() ? searchTerm.trim() : 'Tìm kiếm sản phẩm...'}
          </span>
          <span className={styles.headerPillIcon} aria-hidden="true">
            <Search size={16} />
          </span>
        </button>
      </div>

      {/* Full-Width White Search Panel (Uniqlo Style, Portal) */}
      {isPanelOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={styles.panelBackdrop}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                handleClosePanel()
              }
            }}
          >
            <div
              ref={panelSurfaceRef}
              className={styles.panelSurface}
              role="dialog"
              aria-modal="true"
              aria-label="Tìm kiếm sản phẩm"
            >
              <div className={styles.panelContainer}>
                {/* Top Row: Back Arrow + Large Rounded Input (Magnifier on Right) + Close X */}
                <div className={styles.panelTopRow}>
                  <button
                    type="button"
                    onClick={handleClosePanel}
                    className={styles.panelIconBtn}
                    aria-label="Quay lại"
                  >
                    <ArrowLeft size={20} aria-hidden="true" />
                  </button>

                  <form
                    role="search"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (trimmedQuery.length > 0) {
                        submitQueryNavigation(trimmedQuery)
                      } else {
                        navigateToSearchPage()
                      }
                    }}
                    className={styles.panelSearchForm}
                  >
                    <div className={styles.panelInputWrapper}>
                      <input
                        ref={panelInputRef}
                        type="search"
                        value={searchTerm}
                        onChange={handleInputChange}
                        onKeyDown={handlePanelKeyDown}
                        placeholder="Bạn đang tìm kiếm gì?"
                        aria-label="Tìm kiếm sản phẩm"
                        autoComplete="off"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={true}
                        aria-controls="ombre-search-panel-listbox"
                        aria-activedescendant={activeDescendantId}
                        className={styles.panelInput}
                      />

                      {searchTerm.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearInput}
                          className={styles.panelClearBtn}
                          aria-label="Xóa từ khóa tìm kiếm"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (trimmedQuery.length > 0) {
                            submitQueryNavigation(trimmedQuery)
                          } else {
                            navigateToSearchPage()
                          }
                        }}
                        className={styles.panelSubmitBtn}
                        aria-label="Tìm kiếm"
                      >
                        <Search size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </form>

                  <button
                    type="button"
                    onClick={handleClosePanel}
                    className={styles.panelIconBtn}
                    aria-label="Đóng tìm kiếm"
                  >
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>

                {/* Panel Body */}
                <div
                  id="ombre-search-panel-listbox"
                  className={styles.panelBody}
                  role="listbox"
                  aria-label="Gợi ý tìm kiếm"
                >
                  {isQueryActive ? (
                    isLoading ? (
                      <div className={styles.suggestionsLoading} role="status" aria-live="polite">
                        <span className={styles.suggestionsSpinner} aria-hidden="true" />
                        <span>Đang tìm kiếm...</span>
                      </div>
                    ) : visibleSuggestions.length > 0 ? (
                      <ul className={styles.suggestionsList}>
                        {visibleSuggestions.map((item, index) => {
                          const thumbKey = String(item.id)
                          const hasValidThumb =
                            Boolean(item.thumbnail) && !failedThumbIds[thumbKey]

                          return (
                            <li
                              key={item.id}
                              id={`search-panel-product-${item.id}`}
                              role="option"
                              aria-selected={index === highlightedIndex}
                              className={cn(
                                styles.suggestionItem,
                                index === highlightedIndex && styles.suggestionItemActive
                              )}
                              onMouseEnter={() => setHighlightedIndex(index)}
                              onClick={() =>
                                handleSelectItem({
                                  type: 'product',
                                  id: `search-panel-product-${item.id}`,
                                  product: item,
                                })
                              }
                            >
                              <div className={styles.suggestionThumbWrapper}>
                                {hasValidThumb ? (
                                  <img
                                    src={item.thumbnail ?? ''}
                                    alt={item.name}
                                    className={styles.suggestionThumb}
                                    loading="lazy"
                                    onError={() =>
                                      setFailedThumbIds((prev) => ({
                                        ...prev,
                                        [thumbKey]: true,
                                      }))
                                    }
                                  />
                                ) : (
                                  <div className={styles.suggestionThumbFallback}>
                                    <span>{BRAND_NAME.slice(0, 2)}</span>
                                  </div>
                                )}
                              </div>
                              <div className={styles.suggestionInfo}>
                                <span className={styles.suggestionName}>{item.name}</span>
                                <span className={styles.suggestionPrice}>
                                  {formatCurrency(item.price)}
                                </span>
                              </div>
                            </li>
                          )
                        })}

                        <li
                          id="search-panel-view-all"
                          role="option"
                          aria-selected={visibleSuggestions.length === highlightedIndex}
                          className={cn(
                            styles.viewAllRow,
                            visibleSuggestions.length === highlightedIndex &&
                              styles.suggestionItemActive
                          )}
                          onMouseEnter={() =>
                            setHighlightedIndex(visibleSuggestions.length)
                          }
                          onClick={() =>
                            handleSelectItem({
                              type: 'view-all',
                              id: 'search-panel-view-all',
                              query: trimmedQuery,
                            })
                          }
                        >
                          <span>Xem tất cả kết quả cho &ldquo;{trimmedQuery}&rdquo;</span>
                          <ArrowRight size={16} aria-hidden="true" />
                        </li>
                      </ul>
                    ) : (
                      <div className={styles.suggestionsEmpty} role="status">
                        <span>Không tìm thấy sản phẩm</span>
                      </div>
                    )
                  ) : (
                    <div className={styles.idleSections}>
                      {/* Section 1: Tìm kiếm phổ biến */}
                      {popularCategories.length > 0 && (
                        <section className={styles.panelSection} aria-label="Tìm kiếm phổ biến">
                          <h3 className={styles.sectionTitle}>Tìm kiếm phổ biến</h3>
                          <div className={styles.trendingChips}>
                            {popularCategories.map((cat, idx) => (
                              <button
                                key={cat.slug}
                                id={`search-panel-category-${cat.slug}`}
                                type="button"
                                role="option"
                                aria-selected={idx === highlightedIndex}
                                className={cn(
                                  styles.trendingChip,
                                  idx === highlightedIndex && styles.trendingChipActive
                                )}
                                onMouseEnter={() => setHighlightedIndex(idx)}
                                onClick={() =>
                                  handleSelectItem({
                                    type: 'category',
                                    id: `search-panel-category-${cat.slug}`,
                                    name: cat.name,
                                    slug: cat.slug,
                                  })
                                }
                              >
                                <Search size={13} className={styles.chipIcon} aria-hidden="true" />
                                <span>{cat.name}</span>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Section 2: Lịch sử tìm kiếm */}
                      <section className={styles.panelSection} aria-label="Lịch sử tìm kiếm">
                        <div className={styles.sectionHeaderRow}>
                          <h3 className={styles.sectionTitle}>Lịch sử tìm kiếm</h3>
                          {recentSearches.length > 0 && (
                            <button
                              type="button"
                              onClick={handleClearRecent}
                              className={styles.trashButton}
                              aria-label="Xóa toàn bộ lịch sử tìm kiếm"
                              title="Xóa lịch sử tìm kiếm"
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        {recentSearches.length > 0 ? (
                          <ul className={styles.historyList}>
                            {recentSearches.map((query, rIdx) => {
                              const optionIdx = popularCategories.length + rIdx
                              return (
                                <li
                                  key={query}
                                  id={`search-panel-recent-${rIdx}`}
                                  role="option"
                                  aria-selected={optionIdx === highlightedIndex}
                                  className={cn(
                                    styles.historyItem,
                                    optionIdx === highlightedIndex &&
                                      styles.suggestionItemActive
                                  )}
                                  onMouseEnter={() => setHighlightedIndex(optionIdx)}
                                  onClick={() =>
                                    handleSelectItem({
                                      type: 'recent',
                                      id: `search-panel-recent-${rIdx}`,
                                      query,
                                    })
                                  }
                                >
                                  <Clock size={15} className={styles.historyIcon} aria-hidden="true" />
                                  <span className={styles.historyText}>{query}</span>
                                </li>
                              )
                            })}
                          </ul>
                        ) : (
                          <p className={styles.historyEmpty}>
                            Lịch sử tìm kiếm sẽ hiện ở đây
                          </p>
                        )}
                      </section>

                      {/* Section 3: Footer CTA ("Không tìm thấy thứ bạn cần?") */}
                      <div className={styles.panelFooterCta}>
                        <p className={styles.ctaPrompt}>Không tìm thấy thứ bạn cần?</p>
                        <button
                          type="button"
                          onClick={() => {
                            cleanupTimersAndClose()
                            navigate('/products')
                          }}
                          className={styles.ctaOutlineButton}
                        >
                          TÌM THEO DANH MỤC
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className={styles.panelBottomLinkRow}>
                  <Link
                    to="/search"
                    onClick={cleanupTimersAndClose}
                    className={styles.panelSearchPageLink}
                  >
                    Xem trang tìm kiếm
                  </Link>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
