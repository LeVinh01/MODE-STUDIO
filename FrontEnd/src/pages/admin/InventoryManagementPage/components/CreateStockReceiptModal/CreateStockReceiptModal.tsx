import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { adminProductService } from '@/services/api/adminProductService'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import type {
  AdminProductDetail,
  AdminProductListItem,
  AdminVariantItem,
} from '@/types/adminProduct'
import type { AdminStockReceipt } from '@/types/adminStockReceipt'
import { Badge, Button, Input, Textarea } from '@/components/common'
import { Modal, Spinner } from '@/components/feedback'
import {
  formatCurrency,
  getApiErrorMessage,
  getApiFieldErrors,
} from '@/utils'
import styles from './CreateStockReceiptModal.module.scss'

const MIN_ITEMS = 1
const MAX_ITEMS = 100
const MAX_QUANTITY = 1_000_000
const MAX_UNIT_COST = 999_999_999_999
const SEARCH_DEBOUNCE_MS = 300

export interface CreateStockReceiptModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (receipt: AdminStockReceipt) => void
}

type UnitCostSource = 'empty' | 'common' | 'manual'

interface VariantDraft {
  variantId: number
  sku: string
  colorName: string
  colorHex: string | null
  sizeName: string
  stockQuantity: number
  quantity: string
  unitCost: string
  unitCostSource: UnitCostSource
  hidden: boolean
}

interface ProductGroupDraft {
  productId: number
  productName: string
  status: 'loading' | 'loaded' | 'error'
  errorMessage: string | null
  commonUnitCost: string
  commonUnitCostError: string | null
  variants: VariantDraft[]
}

interface VariantValidationErrors {
  variantId?: string
  quantity?: string
  unitCost?: string
}

interface IncludedReceiptLine {
  productId: number
  productName: string
  variantId: number
  sku: string
  colorName: string
  sizeName: string
  quantityRaw: string
  unitCostRaw: string
  quantityNum: number | null
  unitCostNum: number | null
}

const parseStrictNonNegativeInt = (raw: string): number | null => {
  const trimmed = raw.trim()
  if (trimmed === '' || !/^\d+$/.test(trimmed)) return null
  const num = Number(trimmed)
  if (!Number.isSafeInteger(num)) return null
  return num
}

const isNetworkOrTimeoutError = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) return false
  return (
    error.code === 'ERR_NETWORK' ||
    error.code === 'ECONNABORTED' ||
    error.code === 'ETIMEDOUT' ||
    !error.response
  )
}

const mapVariantToDraft = (variant: AdminVariantItem): VariantDraft => ({
  variantId: variant.id,
  sku: variant.sku,
  colorName: variant.color?.name ?? 'Không áp dụng',
  colorHex: variant.color?.hexCode ?? null,
  sizeName: variant.size?.name ?? 'Không áp dụng',
  stockQuantity: variant.stockQuantity,
  quantity: '',
  unitCost: '',
  unitCostSource: 'empty',
  hidden: false,
})

const formatVariantDisplay = (line: {
  colorName: string
  sizeName: string
}): string => `${line.colorName} / ${line.sizeName}`

export const CreateStockReceiptModal = ({
  isOpen,
  onClose,
  onSuccess,
}: CreateStockReceiptModalProps) => {
  const submittingRef = useRef(false)
  const productCacheRef = useRef<Record<number, AdminProductDetail>>({})

  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [supplierName, setSupplierName] = useState('')
  const [note, setNote] = useState('')
  const [productGroups, setProductGroups] = useState<ProductGroupDraft[]>([])

  // Trạng thái tìm kiếm sản phẩm duy nhất
  const [productQuery, setProductQuery] = useState('')
  const [productResults, setProductResults] = useState<AdminProductListItem[]>([])
  const [isSearchingProducts, setIsSearchingProducts] = useState(false)
  const [productSearchError, setProductSearchError] = useState<string | null>(
    null,
  )

  // Validation & submit states
  const [supplierError, setSupplierError] = useState<string | null>(null)
  const [itemsError, setItemsError] = useState<string | null>(null)
  const [variantErrors, setVariantErrors] = useState<
    Record<number, VariantValidationErrors>
  >({})
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [isNetworkWarning, setIsNetworkWarning] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const resetForm = useCallback(() => {
    setStep('form')
    setSupplierName('')
    setNote('')
    setProductGroups([])
    setProductQuery('')
    setProductSearchError(null)
    setSupplierError(null)
    setItemsError(null)
    setVariantErrors({})
    setGeneralError(null)
    setIsNetworkWarning(false)
    setIsSubmitting(false)
    submittingRef.current = false
  }, [])

  // Tải danh sách sản phẩm theo từ khóa (debounce 300ms) khi modal mở
  useEffect(() => {
    if (!isOpen) return

    const controller = new AbortController()
    let active = true

    const timer = setTimeout(
      () => {
        setIsSearchingProducts(true)
        setProductSearchError(null)

        adminProductService
          .getAdminProducts(
            {
              search: productQuery.trim() || undefined,
              per_page: 20,
            },
            controller.signal,
          )
          .then((res) => {
            if (!active) return
            setProductResults(res.products)
            setIsSearchingProducts(false)
          })
          .catch((err) => {
            if (!active || axios.isCancel(err)) return
            setProductSearchError(
              getApiErrorMessage(err, 'Không thể tải danh sách sản phẩm.'),
            )
            setIsSearchingProducts(false)
          })
      },
      productQuery.trim() ? SEARCH_DEBOUNCE_MS : 0,
    )

    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [isOpen, productQuery])

  // Tải biến thể của 1 sản phẩm và chỉ cập nhật đúng nhóm sản phẩm đó
  const fetchProductGroupVariants = useCallback(
    async (productId: number, forceRefresh = false) => {
      if (!forceRefresh && productCacheRef.current[productId]) {
        const cached = productCacheRef.current[productId]
        const activeVariants = cached.variants
          .filter((v) => !v.deletedAt)
          .map(mapVariantToDraft)
        setProductGroups((prev) =>
          prev.map((g) =>
            g.productId === productId
              ? {
                  ...g,
                  productName: cached.name || g.productName,
                  status: 'loaded',
                  errorMessage: null,
                  variants: activeVariants,
                }
              : g,
          ),
        )
        return
      }

      setProductGroups((prev) =>
        prev.map((g) =>
          g.productId === productId
            ? { ...g, status: 'loading', errorMessage: null }
            : g,
        ),
      )

      try {
        const detail = await adminProductService.getAdminProductDetail(productId)
        productCacheRef.current[productId] = detail
        const activeVariants = detail.variants
          .filter((v) => !v.deletedAt)
          .map(mapVariantToDraft)

        setProductGroups((prev) =>
          prev.map((g) =>
            g.productId === productId
              ? {
                  ...g,
                  productName: detail.name || g.productName,
                  status: 'loaded',
                  errorMessage: null,
                  variants: activeVariants,
                }
              : g,
          ),
        )
      } catch (err) {
        const message = getApiErrorMessage(
          err,
          'Không thể tải danh sách biến thể của sản phẩm này.',
        )
        setProductGroups((prev) =>
          prev.map((g) =>
            g.productId === productId
              ? { ...g, status: 'error', errorMessage: message }
              : g,
          ),
        )
      }
    },
    [],
  )

  const addedProductIds = useMemo(
    () => new Set(productGroups.map((g) => g.productId)),
    [productGroups],
  )

  const handleSelectProductFromSearch = (product: AdminProductListItem) => {
    if (isSubmitting || submittingRef.current) return
    if (addedProductIds.has(product.id)) return

    setItemsError(null)
    setProductGroups((prev) => [
      ...prev,
      {
        productId: product.id,
        productName: product.name,
        status: 'loading',
        errorMessage: null,
        commonUnitCost: '',
        commonUnitCostError: null,
        variants: [],
      },
    ])

    void fetchProductGroupVariants(product.id, false)
  }

  const handleRetryLoadProduct = (productId: number) => {
    if (isSubmitting || submittingRef.current) return
    void fetchProductGroupVariants(productId, true)
  }

  const handleRemoveProductGroup = (productId: number) => {
    if (isSubmitting || submittingRef.current) return
    const groupToRemove = productGroups.find((g) => g.productId === productId)
    setProductGroups((prev) => prev.filter((g) => g.productId !== productId))
    if (groupToRemove) {
      setVariantErrors((prev) => {
        const next = { ...prev }
        let changed = false
        groupToRemove.variants.forEach((v) => {
          if (next[v.variantId]) {
            delete next[v.variantId]
            changed = true
          }
        })
        return changed ? next : prev
      })
    }
    setItemsError(null)
  }

  const clearVariantFieldError = (
    variantId: number,
    field: keyof VariantValidationErrors,
  ) => {
    setVariantErrors((prev) => {
      const current = prev[variantId]
      if (!current || !current[field]) return prev
      const nextRow = { ...current }
      delete nextRow[field]
      const next = { ...prev }
      if (Object.keys(nextRow).length === 0) {
        delete next[variantId]
      } else {
        next[variantId] = nextRow
      }
      return next
    })
  }

  const handleCommonUnitCostChange = (productId: number, value: string) => {
    setProductGroups((prev) =>
      prev.map((g) =>
        g.productId === productId
          ? { ...g, commonUnitCost: value, commonUnitCostError: null }
          : g,
      ),
    )
  }

  /**
   * Áp dụng giá nhập chung:
   * - Chỉ cập nhật các ô đang trống ('empty') VÀ các ô được điền từ giá chung trước đó ('common').
   * - KHÔNG ghi đè các ô người dùng đã tự sửa tay ('manual').
   */
  const handleApplyCommonUnitCost = (productId: number) => {
    if (isSubmitting || submittingRef.current) return

    const group = productGroups.find((g) => g.productId === productId)
    if (!group) return

    const raw = group.commonUnitCost.trim()
    const parsed = parseStrictNonNegativeInt(raw)

    if (raw === '') {
      setProductGroups((prev) =>
        prev.map((g) =>
          g.productId === productId
            ? {
                ...g,
                commonUnitCostError: 'Vui lòng nhập giá nhập chung trước khi áp dụng.',
              }
            : g,
        ),
      )
      return
    }

    if (parsed === null) {
      setProductGroups((prev) =>
        prev.map((g) =>
          g.productId === productId
            ? {
                ...g,
                commonUnitCostError: 'Giá nhập chung phải là số nguyên không âm.',
              }
            : g,
        ),
      )
      return
    }

    if (parsed > MAX_UNIT_COST) {
      setProductGroups((prev) =>
        prev.map((g) =>
          g.productId === productId
            ? {
                ...g,
                commonUnitCostError: 'Giá nhập chung vượt quá giới hạn cho phép.',
              }
            : g,
        ),
      )
      return
    }

    const updatedVariantIds: number[] = []

    setProductGroups((prev) =>
      prev.map((g) => {
        if (g.productId !== productId) return g
        return {
          ...g,
          commonUnitCostError: null,
          variants: g.variants.map((v) => {
            if (v.unitCostSource === 'empty' || v.unitCostSource === 'common') {
              updatedVariantIds.push(v.variantId)
              return {
                ...v,
                unitCost: String(parsed),
                unitCostSource: 'common',
              }
            }
            return v
          }),
        }
      }),
    )

    if (updatedVariantIds.length > 0) {
      setVariantErrors((prev) => {
        const next = { ...prev }
        let changed = false
        updatedVariantIds.forEach((vid) => {
          if (next[vid]?.unitCost) {
            const copy = { ...next[vid] }
            delete copy.unitCost
            if (Object.keys(copy).length === 0) {
              delete next[vid]
            } else {
              next[vid] = copy
            }
            changed = true
          }
        })
        return changed ? next : prev
      })
    }
  }

  const handleVariantQuantityChange = (
    productId: number,
    variantId: number,
    value: string,
  ) => {
    setProductGroups((prev) =>
      prev.map((g) =>
        g.productId === productId
          ? {
              ...g,
              variants: g.variants.map((v) =>
                v.variantId === variantId ? { ...v, quantity: value } : v,
              ),
            }
          : g,
      ),
    )

    if (value.trim() === '') {
      // Bỏ chọn biến thể -> xóa lỗi của biến thể đó
      setVariantErrors((prev) => {
        if (!prev[variantId]) return prev
        const next = { ...prev }
        delete next[variantId]
        return next
      })
    } else {
      clearVariantFieldError(variantId, 'quantity')
    }
    setItemsError(null)
  }

  const handleVariantUnitCostChange = (
    productId: number,
    variantId: number,
    value: string,
  ) => {
    const nextSource: UnitCostSource =
      value.trim() === '' ? 'empty' : 'manual'

    setProductGroups((prev) =>
      prev.map((g) =>
        g.productId === productId
          ? {
              ...g,
              variants: g.variants.map((v) =>
                v.variantId === variantId
                  ? { ...v, unitCost: value, unitCostSource: nextSource }
                  : v,
              ),
            }
          : g,
      ),
    )
    clearVariantFieldError(variantId, 'unitCost')
  }

  const handleHideVariant = (productId: number, variantId: number) => {
    if (isSubmitting || submittingRef.current) return
    setProductGroups((prev) =>
      prev.map((g) =>
        g.productId === productId
          ? {
              ...g,
              variants: g.variants.map((v) =>
                v.variantId === variantId ? { ...v, hidden: true } : v,
              ),
            }
          : g,
      ),
    )
    setVariantErrors((prev) => {
      if (!prev[variantId]) return prev
      const next = { ...prev }
      delete next[variantId]
      return next
    })
    setItemsError(null)
  }

  const handleRestoreHiddenVariants = (productId: number) => {
    if (isSubmitting || submittingRef.current) return
    setProductGroups((prev) =>
      prev.map((g) =>
        g.productId === productId
          ? {
              ...g,
              variants: g.variants.map((v) =>
                v.hidden ? { ...v, hidden: false } : v,
              ),
            }
          : g,
      ),
    )
    setItemsError(null)
  }

  // Danh sách tất cả biến thể KHÔNG bị ẩn và CÓ nhập số lượng (sẽ đưa vào phiếu)
  const includedLines = useMemo<IncludedReceiptLine[]>(() => {
    const lines: IncludedReceiptLine[] = []
    productGroups.forEach((group) => {
      if (group.status !== 'loaded') return
      group.variants.forEach((v) => {
        if (!v.hidden && v.quantity.trim() !== '') {
          lines.push({
            productId: group.productId,
            productName: group.productName,
            variantId: v.variantId,
            sku: v.sku,
            colorName: v.colorName,
            sizeName: v.sizeName,
            quantityRaw: v.quantity,
            unitCostRaw: v.unitCost,
            quantityNum: parseStrictNonNegativeInt(v.quantity),
            unitCostNum: parseStrictNonNegativeInt(v.unitCost),
          })
        }
      })
    })
    return lines
  }, [productGroups])

  // Tổng hợp chân form
  const summary = useMemo(() => {
    let totalQuantity = 0
    let totalAmount = 0
    let incompleteCount = 0

    includedLines.forEach((line) => {
      const isQtyValid =
        line.quantityNum !== null &&
        line.quantityNum >= 1 &&
        line.quantityNum <= MAX_QUANTITY
      const isCostValid =
        line.unitCostNum !== null &&
        line.unitCostNum >= 0 &&
        line.unitCostNum <= MAX_UNIT_COST

      if (isQtyValid && line.quantityNum !== null) {
        totalQuantity += line.quantityNum
      }
      if (isQtyValid && isCostValid && line.quantityNum !== null && line.unitCostNum !== null) {
        totalAmount += line.quantityNum * line.unitCostNum
      } else {
        incompleteCount += 1
      }
    })

    const lineCount = includedLines.length
    const isOverLimit = lineCount > MAX_ITEMS

    return {
      lineCount,
      totalQuantity,
      totalAmount,
      incompleteCount,
      isOverLimit,
    }
  }, [includedLines])

  const handleClose = () => {
    if (isSubmitting || submittingRef.current) return
    resetForm()
    onClose()
  }

  const validateForm = (): boolean => {
    let valid = true
    const nextVariantErrors: Record<number, VariantValidationErrors> = {}

    setSupplierError(null)
    setItemsError(null)
    setGeneralError(null)
    setIsNetworkWarning(false)

    const trimmedSupplier = supplierName.trim()
    if (!trimmedSupplier) {
      setSupplierError('Vui lòng nhập tên nhà cung cấp.')
      valid = false
    } else if (trimmedSupplier.length > 150) {
      setSupplierError('Tên nhà cung cấp tối đa 150 ký tự.')
      valid = false
    }

    if (includedLines.length < MIN_ITEMS) {
      setItemsError(
        'Vui lòng nhập số lượng cho ít nhất một biến thể để tạo phiếu nhập.',
      )
      valid = false
    } else if (includedLines.length > MAX_ITEMS) {
      setItemsError(
        `Một phiếu nhập tối đa ${MAX_ITEMS} dòng biến thể (hiện đang chọn ${includedLines.length} dòng). Vui lòng giảm bớt số dòng.`,
      )
      valid = false
    }

    // Kiểm tra an toàn không trùng biến thể
    const variantCounts = new Map<number, number>()
    includedLines.forEach((line) => {
      variantCounts.set(
        line.variantId,
        (variantCounts.get(line.variantId) ?? 0) + 1,
      )
    })

    includedLines.forEach((line) => {
      const errors: VariantValidationErrors = {}

      if ((variantCounts.get(line.variantId) ?? 0) > 1) {
        errors.variantId =
          'Không được nhập trùng biến thể trong cùng một phiếu.'
      }

      if (line.quantityNum === null) {
        errors.quantity = 'Số lượng phải là số nguyên dương.'
      } else if (line.quantityNum < 1) {
        errors.quantity = 'Số lượng nhập tối thiểu là 1.'
      } else if (line.quantityNum > MAX_QUANTITY) {
        errors.quantity = `Số lượng nhập tối đa ${MAX_QUANTITY.toLocaleString('vi-VN')}.`
      }

      // Ô giá nhập để trống là lỗi, KHÔNG tự hiểu là 0
      if (line.unitCostRaw.trim() === '') {
        errors.unitCost = 'Vui lòng nhập giá nhập (không được để trống).'
      } else if (line.unitCostNum === null) {
        errors.unitCost = 'Giá nhập phải là số nguyên không âm.'
      } else if (line.unitCostNum > MAX_UNIT_COST) {
        errors.unitCost = 'Giá nhập vượt quá giới hạn cho phép.'
      }

      if (Object.keys(errors).length > 0) {
        nextVariantErrors[line.variantId] = errors
        valid = false
      }
    })

    setVariantErrors(nextVariantErrors)
    return valid
  }

  const handleProceedToConfirm = (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting || submittingRef.current) return
    if (!validateForm()) return
    setStep('confirm')
  }

  // Parse lỗi 422 từ Backend thành thông báo rõ đúng biến thể
  const applyBackendValidationErrors = (error: unknown) => {
    const fieldErrors = getApiFieldErrors(error)
    const nextVariantErrors: Record<number, VariantValidationErrors> = {}
    const summaryLines: string[] = []

    Object.entries(fieldErrors).forEach(([field, msg]) => {
      if (field === 'supplier_name') {
        setSupplierError(msg)
        summaryLines.push(`Nhà cung cấp: ${msg}`)
        return
      }
      if (field === 'items') {
        setItemsError(msg)
        summaryLines.push(msg)
        return
      }

      const match = field.match(/^items\.(\d+)(?:\.(\w+))?$/)
      if (match) {
        const index = Number(match[1])
        const subField = match[2]
        const targetLine = includedLines[index]

        if (targetLine) {
          summaryLines.push(
            `${targetLine.productName} (${targetLine.sku} - ${formatVariantDisplay(targetLine)}): ${msg}`,
          )
          const current = nextVariantErrors[targetLine.variantId] ?? {}
          if (subField === 'variant_id') current.variantId = msg
          else if (subField === 'quantity') current.quantity = msg
          else if (subField === 'unit_cost') current.unitCost = msg
          else current.variantId = msg
          nextVariantErrors[targetLine.variantId] = current
        } else {
          summaryLines.push(`Dòng ${index + 1}: ${msg}`)
        }
        return
      }

      summaryLines.push(msg)
    })

    if (Object.keys(nextVariantErrors).length > 0) {
      setVariantErrors(nextVariantErrors)
    }

    if (summaryLines.length > 0) {
      setGeneralError(summaryLines.join(' | '))
    } else {
      setGeneralError(
        getApiErrorMessage(
          error,
          'Dữ liệu phiếu nhập không hợp lệ. Vui lòng kiểm tra lại.',
        ),
      )
    }
  }

  const handleConfirmSubmit = async () => {
    if (isSubmitting || submittingRef.current) return
    if (includedLines.length > MAX_ITEMS || includedLines.length < MIN_ITEMS) {
      setStep('form')
      validateForm()
      return
    }

    submittingRef.current = true
    setIsSubmitting(true)
    setGeneralError(null)
    setIsNetworkWarning(false)

    try {
      const created = await adminStockReceiptService.createStockReceipt({
        supplier_name: supplierName.trim(),
        note: note.trim() ? note.trim() : null,
        items: includedLines.map((line) => ({
          variant_id: line.variantId,
          quantity: line.quantityNum as number,
          unit_cost: line.unitCostNum as number,
        })),
      })

      resetForm()
      onSuccess(created)
    } catch (err) {
      if (isNetworkOrTimeoutError(err)) {
        setIsNetworkWarning(true)
        setGeneralError(
          'Mất kết nối hoặc quá thời gian phản hồi khi lưu phiếu. Không tự động gửi lại để tránh tạo trùng phiếu — vui lòng kiểm tra lại danh sách phiếu nhập trước khi thử lại.',
        )
      } else if (axios.isAxiosError(err) && err.response?.status === 422) {
        applyBackendValidationErrors(err)
        setStep('form')
      } else {
        setGeneralError(
          getApiErrorMessage(
            err,
            'Không thể tạo phiếu nhập kho. Vui lòng thử lại.',
          ),
        )
      }
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={
        step === 'form'
          ? 'Tạo phiếu nhập kho'
          : 'Xác nhận thông tin phiếu nhập kho'
      }
      description={
        step === 'form'
          ? 'Tìm và chọn sản phẩm, sau đó nhập số lượng và giá nhập cho các biến thể cần nhập (tối đa 100 dòng).'
          : 'Vui lòng kiểm tra kỹ trước khi lưu. Phiếu nhập sau khi tạo không thể sửa hoặc xóa.'
      }
      size="lg"
      className={styles.wideModal}
      closeOnOverlayClick={!isSubmitting}
      closeOnEsc={!isSubmitting}
      showCloseButton={!isSubmitting}
      footer={
        step === 'form' ? (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={handleClose}
              disabled={isSubmitting}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              form="create-stock-receipt-form"
              variant="primary"
              disabled={isSubmitting || summary.isOverLimit}
            >
              Xem lại & xác nhận
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep('form')}
              disabled={isSubmitting}
            >
              Quay lại chỉnh sửa
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleConfirmSubmit}
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Đang lưu phiếu...' : 'Xác nhận tạo phiếu'}
            </Button>
          </>
        )
      }
    >
      {generalError && (
        <div
          className={`${styles.errorAlert} ${isNetworkWarning ? styles.warningAlert : ''}`}
          role="alert"
        >
          <AlertCircle size={18} className={styles.alertIcon} />
          <span>{generalError}</span>
        </div>
      )}

      {step === 'form' ? (
        <form
          id="create-stock-receipt-form"
          className={styles.form}
          onSubmit={handleProceedToConfirm}
          noValidate
        >
          <div className={styles.headerFields}>
            <Input
              label="Nhà cung cấp *"
              placeholder="Ví dụ: Công ty May mặc Minh Anh"
              value={supplierName}
              maxLength={150}
              onChange={(e) => {
                setSupplierName(e.target.value)
                if (supplierError) setSupplierError(null)
              }}
              errorMessage={supplierError ?? undefined}
              disabled={isSubmitting}
              fullWidth
            />

            <Textarea
              label="Ghi chú"
              placeholder="Thông tin lô hàng, số hóa đơn giao nhận (không bắt buộc)"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={isSubmitting}
              fullWidth
            />
          </div>

          {/* Một ô tìm sản phẩm duy nhất + kết quả ngay bên dưới */}
          <div className={styles.searchSection}>
            <Input
              label="Tìm sản phẩm"
              placeholder="Nhập tên sản phẩm để tìm và bấm chọn..."
              leftIcon={<Search size={16} />}
              rightIcon={isSearchingProducts ? <Spinner size="sm" /> : undefined}
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              errorMessage={productSearchError ?? undefined}
              disabled={isSubmitting}
              fullWidth
            />

            <div
              className={styles.searchResults}
              role="listbox"
              aria-label="Kết quả tìm kiếm sản phẩm"
            >
              {isSearchingProducts && productResults.length === 0 ? (
                <div className={styles.searchState}>
                  <Spinner size="sm" />
                  <span>Đang tìm kiếm sản phẩm...</span>
                </div>
              ) : productResults.length === 0 ? (
                <div className={styles.searchState}>
                  <span>Không tìm thấy sản phẩm phù hợp.</span>
                </div>
              ) : (
                productResults.map((product) => {
                  const isAdded = addedProductIds.has(product.id)
                  return (
                    <button
                      key={product.id}
                      type="button"
                      className={`${styles.searchResultItem} ${isAdded ? styles.searchResultAdded : ''}`}
                      onClick={() => handleSelectProductFromSearch(product)}
                      disabled={isSubmitting || isAdded}
                    >
                      <div className={styles.searchResultInfo}>
                        <span className={styles.searchResultName}>
                          {product.name}
                        </span>
                        <span className={styles.searchResultMeta}>
                          {product.variantsCount} biến thể · Tồn:{' '}
                          {product.totalStock}
                        </span>
                      </div>
                      {isAdded ? (
                        <Badge variant="success" size="sm">
                          <Check size={12} /> Đã thêm
                        </Badge>
                      ) : (
                        <span className={styles.addTag}>
                          <Plus size={14} /> Thêm
                        </span>
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </div>

          {itemsError && (
            <div className={styles.inlineError} role="alert">
              {itemsError}
            </div>
          )}

          {summary.isOverLimit && !itemsError && (
            <div className={styles.inlineError} role="alert">
              Một phiếu nhập tối đa {MAX_ITEMS} dòng biến thể (hiện đang chọn{' '}
              {summary.lineCount} dòng). Vui lòng giảm bớt số dòng trước khi xác
              nhận.
            </div>
          )}

          {/* Danh sách nhóm sản phẩm đã chọn */}
          <div className={styles.groupsList}>
            {productGroups.length === 0 ? (
              <div className={styles.emptyGroups}>
                Chưa có sản phẩm nào được chọn. Hãy bấm vào sản phẩm ở danh sách
                kết quả bên trên để thêm bảng biến thể.
              </div>
            ) : (
              productGroups.map((group) => {
                const visibleVariants = group.variants.filter((v) => !v.hidden)
                const hiddenCount = group.variants.length - visibleVariants.length
                const selectedInGroup = visibleVariants.filter(
                  (v) => v.quantity.trim() !== '',
                ).length

                return (
                  <section
                    key={group.productId}
                    className={styles.groupCard}
                    data-testid={`product-group-${group.productId}`}
                  >
                    <div className={styles.groupHeader}>
                      <div className={styles.groupTitleBlock}>
                        <h4 className={styles.groupTitle}>
                          {group.productName}
                        </h4>
                        <span className={styles.groupMeta}>
                          {group.status === 'loaded'
                            ? `Đã chọn ${selectedInGroup}/${visibleVariants.length} biến thể`
                            : group.status === 'loading'
                              ? 'Đang tải biến thể...'
                              : 'Không tải được biến thể'}
                        </span>
                      </div>

                      <div className={styles.groupHeaderActions}>
                        {group.status === 'loaded' && hiddenCount > 0 && (
                          <button
                            type="button"
                            className={styles.restoreHiddenBtn}
                            onClick={() =>
                              handleRestoreHiddenVariants(group.productId)
                            }
                            disabled={isSubmitting}
                          >
                            Hiện lại các dòng đã ẩn ({hiddenCount})
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.removeGroupBtn}
                          onClick={() =>
                            handleRemoveProductGroup(group.productId)
                          }
                          disabled={isSubmitting}
                          aria-label={`Xóa nhóm ${group.productName}`}
                        >
                          <Trash2 size={15} />
                          <span>Xóa nhóm</span>
                        </button>
                      </div>
                    </div>

                    {group.status === 'loading' ? (
                      <div className={styles.groupStateBox}>
                        <Spinner size="sm" />
                        <span>Đang tải danh sách biến thể...</span>
                      </div>
                    ) : group.status === 'error' ? (
                      <div className={styles.groupErrorBox} role="alert">
                        <div className={styles.groupErrorText}>
                          <AlertCircle size={16} />
                          <span>
                            {group.errorMessage ||
                              'Không thể tải danh sách biến thể.'}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          leftIcon={<RotateCcw size={14} />}
                          onClick={() => handleRetryLoadProduct(group.productId)}
                          disabled={isSubmitting}
                        >
                          Thử lại
                        </Button>
                      </div>
                    ) : group.variants.length === 0 ? (
                      <div className={styles.groupStateBox}>
                        <span>
                          Sản phẩm này hiện không có biến thể khả dụng để nhập
                          kho.
                        </span>
                      </div>
                    ) : (
                      <>
                        {/* Giá nhập chung cho từng sản phẩm */}
                        <div className={styles.commonCostBar}>
                          <div className={styles.commonCostInputWrap}>
                            <Input
                              label={`Giá nhập chung (VNĐ) — ${group.productName}`}
                              type="number"
                              min={0}
                              max={MAX_UNIT_COST}
                              step={1}
                              inputMode="numeric"
                              placeholder="Nhập giá chung rồi bấm Áp dụng"
                              value={group.commonUnitCost}
                              onChange={(e) =>
                                handleCommonUnitCostChange(
                                  group.productId,
                                  e.target.value,
                                )
                              }
                              errorMessage={
                                group.commonUnitCostError ?? undefined
                              }
                              disabled={isSubmitting}
                              fullWidth
                            />
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              handleApplyCommonUnitCost(group.productId)
                            }
                            disabled={isSubmitting}
                            className={styles.applyCommonBtn}
                          >
                            Áp dụng
                          </Button>
                        </div>

                        {visibleVariants.length === 0 ? (
                          <div className={styles.groupStateBox}>
                            <span>
                              Đã ẩn toàn bộ biến thể khỏi phiếu này.
                            </span>
                            <button
                              type="button"
                              className={styles.restoreHiddenBtn}
                              onClick={() =>
                                handleRestoreHiddenVariants(group.productId)
                              }
                              disabled={isSubmitting}
                            >
                              Hiện lại các dòng đã ẩn ({hiddenCount})
                            </button>
                          </div>
                        ) : (
                        <div className={styles.variantTableWrapper}>
                          <table className={styles.variantTable}>
                            <thead>
                              <tr>
                                <th>Màu</th>
                                <th>Size</th>
                                <th>SKU</th>
                                <th className={styles.numCol}>Tồn</th>
                                <th className={styles.inputCol}>Số lượng</th>
                                <th className={styles.costCol}>Giá nhập (VNĐ)</th>
                                <th className={styles.numCol}>Thành tiền</th>
                                <th className={styles.hideCol} aria-label="Ẩn dòng" />
                              </tr>
                            </thead>
                            <tbody>
                              {visibleVariants.map((variant) => {
                                const err = variantErrors[variant.variantId]
                                const isIncluded = variant.quantity.trim() !== ''
                                const qtyNum = parseStrictNonNegativeInt(
                                  variant.quantity,
                                )
                                const costNum = parseStrictNonNegativeInt(
                                  variant.unitCost,
                                )
                                const lineTotal =
                                  isIncluded &&
                                  qtyNum !== null &&
                                  qtyNum >= 1 &&
                                  costNum !== null &&
                                  costNum >= 0
                                    ? qtyNum * costNum
                                    : null

                                return (
                                  <tr
                                    key={variant.variantId}
                                    data-testid={`variant-row-${variant.variantId}`}
                                    className={
                                      isIncluded ? styles.variantRowActive : ''
                                    }
                                  >
                                    <td>
                                      <div className={styles.colorCell}>
                                        {variant.colorHex && (
                                          <span
                                            className={styles.colorSwatch}
                                            style={{
                                              backgroundColor: variant.colorHex,
                                            }}
                                          />
                                        )}
                                        <span>{variant.colorName}</span>
                                      </div>
                                    </td>
                                    <td>{variant.sizeName}</td>
                                    <td className={styles.mono}>{variant.sku}</td>
                                    <td className={styles.numCol}>
                                      {variant.stockQuantity}
                                    </td>
                                    <td className={styles.inputCol}>
                                      <Input
                                        aria-label={`Số lượng ${variant.sku}`}
                                        type="number"
                                        min={1}
                                        max={MAX_QUANTITY}
                                        step={1}
                                        inputMode="numeric"
                                        placeholder="—"
                                        value={variant.quantity}
                                        onChange={(e) =>
                                          handleVariantQuantityChange(
                                            group.productId,
                                            variant.variantId,
                                            e.target.value,
                                          )
                                        }
                                        errorMessage={
                                          err?.quantity ?? err?.variantId
                                        }
                                        disabled={isSubmitting}
                                        fullWidth
                                      />
                                    </td>
                                    <td className={styles.costCol}>
                                      <Input
                                        aria-label={`Giá nhập ${variant.sku}`}
                                        type="number"
                                        min={0}
                                        max={MAX_UNIT_COST}
                                        step={1}
                                        inputMode="numeric"
                                        placeholder="Nhập giá"
                                        value={variant.unitCost}
                                        onChange={(e) =>
                                          handleVariantUnitCostChange(
                                            group.productId,
                                            variant.variantId,
                                            e.target.value,
                                          )
                                        }
                                        errorMessage={err?.unitCost}
                                        disabled={isSubmitting}
                                        fullWidth
                                      />
                                    </td>
                                    <td className={styles.numColStrong}>
                                      {lineTotal !== null
                                        ? formatCurrency(lineTotal)
                                        : '—'}
                                    </td>
                                    <td className={styles.hideCol}>
                                      <button
                                        type="button"
                                        className={styles.hideRowBtn}
                                        title="Ẩn khỏi phiếu này"
                                        aria-label={`Ẩn biến thể ${variant.sku} khỏi phiếu này`}
                                        onClick={() =>
                                          handleHideVariant(
                                            group.productId,
                                            variant.variantId,
                                          )
                                        }
                                        disabled={isSubmitting}
                                      >
                                        <X size={15} />
                                      </button>
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                        )}
                      </>
                    )}
                  </section>
                )
              })
            )}
          </div>

          {/* Tổng hợp cố định ở chân form */}
          <div className={styles.stickySummary} data-testid="receipt-summary">
            <div className={styles.summaryMetrics}>
              <div className={styles.totalItem}>
                <span>Số dòng:</span>
                <strong
                  className={summary.isOverLimit ? styles.overLimitText : ''}
                >
                  {summary.lineCount}/{MAX_ITEMS}
                </strong>
              </div>
              <div className={styles.totalItem}>
                <span>Tổng số lượng:</span>
                <strong>{summary.totalQuantity.toLocaleString('vi-VN')}</strong>
              </div>
              <div className={styles.totalItem}>
                <span>Tổng tiền:</span>
                <strong className={styles.totalAmount}>
                  {formatCurrency(summary.totalAmount)}
                </strong>
              </div>
            </div>

            {summary.incompleteCount > 0 && (
              <div className={styles.incompleteNote} role="status">
                <AlertCircle size={14} />
                <span>
                  Chưa hoàn tất: còn {summary.incompleteCount} dòng thiếu giá
                  nhập hoặc dữ liệu chưa hợp lệ (chưa tính vào tổng tiền).
                </span>
              </div>
            )}
          </div>
        </form>
      ) : (
        <div className={styles.confirmContainer}>
          <div className={styles.confirmNotice}>
            <CheckCircle2 size={18} />
            <span>
              Tồn kho của các biến thể dưới đây sẽ được cộng thêm ngay sau khi
              xác nhận. Phiếu nhập không thể sửa hoặc xóa sau khi lưu.
            </span>
          </div>

          <div className={styles.confirmMeta}>
            <div>
              <span className={styles.confirmLabel}>Nhà cung cấp:</span>{' '}
              <strong>{supplierName.trim()}</strong>
            </div>
            {note.trim() && (
              <div>
                <span className={styles.confirmLabel}>Ghi chú:</span>{' '}
                <span>{note.trim()}</span>
              </div>
            )}
          </div>

          <div className={styles.confirmTableWrapper}>
            <table className={styles.confirmTable}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Sản phẩm</th>
                  <th>SKU</th>
                  <th>Màu / Size</th>
                  <th className={styles.numCol}>SL</th>
                  <th className={styles.numCol}>Giá nhập</th>
                  <th className={styles.numCol}>Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {includedLines.map((line, idx) => {
                  const qty = line.quantityNum ?? 0
                  const cost = line.unitCostNum ?? 0
                  return (
                    <tr key={line.variantId}>
                      <td>{idx + 1}</td>
                      <td>{line.productName}</td>
                      <td className={styles.mono}>{line.sku}</td>
                      <td>{formatVariantDisplay(line)}</td>
                      <td className={styles.numCol}>
                        {qty.toLocaleString('vi-VN')}
                      </td>
                      <td className={styles.numCol}>{formatCurrency(cost)}</td>
                      <td className={styles.numColStrong}>
                        {formatCurrency(qty * cost)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className={styles.stickySummary}>
            <div className={styles.summaryMetrics}>
              <div className={styles.totalItem}>
                <span>Số dòng:</span>
                <strong>
                  {summary.lineCount}/{MAX_ITEMS}
                </strong>
              </div>
              <div className={styles.totalItem}>
                <span>Tổng số lượng:</span>
                <strong>{summary.totalQuantity.toLocaleString('vi-VN')}</strong>
              </div>
              <div className={styles.totalItem}>
                <span>Tổng giá trị phiếu:</span>
                <strong className={styles.totalAmount}>
                  {formatCurrency(summary.totalAmount)}
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

export default CreateStockReceiptModal
