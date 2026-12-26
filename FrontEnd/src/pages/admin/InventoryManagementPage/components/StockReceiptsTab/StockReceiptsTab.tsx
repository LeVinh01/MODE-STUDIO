import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { AlertCircle, Eye, FileText, Plus, Upload } from 'lucide-react'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import type { AdminStockReceipt } from '@/types/adminStockReceipt'
import type { ApiPaginationMeta } from '@/types/api'
import { Button } from '@/components/common'
import { EmptyState, Spinner } from '@/components/feedback'
import { Pagination } from '@/components/navigation/Pagination'
import { useMediaQuery } from '@/hooks'
import { formatCurrency, formatDateTime, getApiErrorMessage } from '@/utils'
import { StockReceiptDetailModal } from '../StockReceiptDetailModal'
import styles from './StockReceiptsTab.module.scss'

const PER_PAGE = 15

export interface StockReceiptsTabProps {
  isAdmin: boolean
  page: number
  onPageChange: (page: number) => void
  onOpenCreate: () => void
  onOpenImportCsv?: () => void
  refreshSignal: number
}

export const StockReceiptsTab = ({
  isAdmin,
  page,
  onPageChange,
  onOpenCreate,
  onOpenImportCsv,
  refreshSignal,
}: StockReceiptsTabProps) => {
  const isDesktop = useMediaQuery('(min-width: 768px)')

  const [receipts, setReceipts] = useState<AdminStockReceipt[]>([])
  const [meta, setMeta] = useState<ApiPaginationMeta | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [selectedReceipt, setSelectedReceipt] =
    useState<AdminStockReceipt | null>(null)

  const fetchReceipts = useCallback(() => {
    const controller = new AbortController()
    let active = true

    adminStockReceiptService
      .getStockReceipts(
        {
          page,
          per_page: PER_PAGE,
        },
        controller.signal,
      )
      .then((res) => {
        if (!active) return
        setReceipts(res.receipts)
        setMeta(res.meta)
        setErrorMessage(null)
        setIsLoading(false)

        if (
          res.meta.total > 0 &&
          res.meta.last_page > 0 &&
          page > res.meta.last_page
        ) {
          onPageChange(res.meta.last_page)
        }
      })
      .catch((err) => {
        if (!active || axios.isCancel(err)) return
        setIsLoading(false)
        setErrorMessage(
          getApiErrorMessage(err, 'Không thể tải danh sách phiếu nhập kho.'),
        )
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [page, onPageChange])

  useEffect(() => {
    const cancel = fetchReceipts()
    return cancel
  }, [fetchReceipts, refreshSignal])

  const handleRetry = () => {
    setIsLoading(true)
    setErrorMessage(null)
    fetchReceipts()
  }

  return (
    <div className={styles.receiptsTab}>
      <div className={styles.summaryBar}>
        <div className={styles.summaryLeft}>
          <span className={styles.summaryIcon}>
            <FileText size={18} />
          </span>
          <span>
            Tổng cộng{' '}
            <strong className={styles.summaryCount}>
              {meta?.total ?? 0}
            </strong>{' '}
            phiếu nhập kho
          </span>
        </div>

        {isAdmin && (
          <div className={styles.summaryActions}>
            {onOpenImportCsv && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Upload size={16} />}
                onClick={onOpenImportCsv}
              >
                Nhập từ CSV
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={16} />}
              onClick={onOpenCreate}
            >
              Tạo phiếu nhập
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className={styles.stateBox}>
          <Spinner size="lg" />
          <p className={styles.loadingText}>
            Đang tải danh sách phiếu nhập kho...
          </p>
        </div>
      ) : errorMessage ? (
        <div className={styles.stateBox} role="alert">
          <AlertCircle size={32} className={styles.errorIcon} />
          <p className={styles.errorText}>{errorMessage}</p>
          <Button variant="secondary" size="sm" onClick={handleRetry}>
            Thử lại
          </Button>
        </div>
      ) : receipts.length === 0 ? (
        <EmptyState
          icon={<FileText size={48} />}
          title="Chưa có phiếu nhập kho nào"
          description={
            isAdmin
              ? 'Tạo phiếu nhập đầu tiên để ghi nhận nhập hàng và tự động cập nhật tồn kho.'
              : 'Hiện chưa có phiếu nhập kho nào được ghi nhận.'
          }
          action={
            isAdmin ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus size={16} />}
                onClick={onOpenCreate}
              >
                Tạo phiếu nhập
              </Button>
            ) : undefined
          }
        />
      ) : isDesktop ? (
        <div className={styles.tableCard}>
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Nhà cung cấp</th>
                  <th>Ngày tạo</th>
                  <th>Người tạo</th>
                  <th className={styles.numCol}>Tổng SL</th>
                  <th className={styles.numCol}>Tổng giá trị</th>
                  <th className={styles.actionCol}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map((receipt) => (
                  <tr key={receipt.id}>
                    <td>
                      <button
                        type="button"
                        className={styles.codeButton}
                        onClick={() => setSelectedReceipt(receipt)}
                      >
                        {receipt.receiptCode}
                      </button>
                    </td>
                    <td className={styles.supplierCell}>
                      {receipt.supplierName}
                    </td>
                    <td className={styles.dateCell}>
                      {receipt.createdAt
                        ? formatDateTime(receipt.createdAt)
                        : '—'}
                    </td>
                    <td className={styles.creatorCell}>
                      {receipt.creator?.fullName ||
                        receipt.creator?.email ||
                        'Hệ thống'}
                    </td>
                    <td className={styles.numCol}>
                      {receipt.totalQuantity.toLocaleString('vi-VN')}
                    </td>
                    <td className={styles.numColStrong}>
                      {formatCurrency(receipt.totalAmount)}
                    </td>
                    <td className={styles.actionCol}>
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Eye size={14} />}
                        onClick={() => setSelectedReceipt(receipt)}
                      >
                        Chi tiết
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {meta && meta.last_page > 1 && (
            <div className={styles.paginationWrapper}>
              <Pagination
                page={page}
                totalPages={meta.last_page}
                onChange={onPageChange}
                ariaLabel="Phân trang phiếu nhập kho"
              />
            </div>
          )}
        </div>
      ) : (
        <div className={styles.cardList}>
          {receipts.map((receipt) => (
            <div key={receipt.id} className={styles.cardItem}>
              <div className={styles.cardHeader}>
                <button
                  type="button"
                  className={styles.codeButton}
                  onClick={() => setSelectedReceipt(receipt)}
                >
                  {receipt.receiptCode}
                </button>
                <span className={styles.dateCell}>
                  {receipt.createdAt ? formatDateTime(receipt.createdAt) : '—'}
                </span>
              </div>

              <div className={styles.cardBody}>
                <div className={styles.cardRow}>
                  <span className={styles.cardLabel}>Nhà cung cấp:</span>
                  <span className={styles.cardValue}>
                    {receipt.supplierName}
                  </span>
                </div>
                <div className={styles.cardRow}>
                  <span className={styles.cardLabel}>Người tạo:</span>
                  <span className={styles.cardValue}>
                    {receipt.creator?.fullName ||
                      receipt.creator?.email ||
                      'Hệ thống'}
                  </span>
                </div>
                <div className={styles.cardRow}>
                  <span className={styles.cardLabel}>Tổng số lượng:</span>
                  <span className={styles.cardValue}>
                    {receipt.totalQuantity.toLocaleString('vi-VN')}
                  </span>
                </div>
                <div className={styles.cardRow}>
                  <span className={styles.cardLabel}>Tổng giá trị:</span>
                  <strong className={styles.cardValueStrong}>
                    {formatCurrency(receipt.totalAmount)}
                  </strong>
                </div>
              </div>

              <div className={styles.cardFooter}>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  leftIcon={<Eye size={14} />}
                  onClick={() => setSelectedReceipt(receipt)}
                >
                  Xem chi tiết
                </Button>
              </div>
            </div>
          ))}

          {meta && meta.last_page > 1 && (
            <div className={styles.paginationWrapper}>
              <Pagination
                page={page}
                totalPages={meta.last_page}
                onChange={onPageChange}
                ariaLabel="Phân trang phiếu nhập kho"
              />
            </div>
          )}
        </div>
      )}

      <StockReceiptDetailModal
        isOpen={Boolean(selectedReceipt)}
        onClose={() => setSelectedReceipt(null)}
        receiptId={selectedReceipt?.id ?? null}
        initialReceipt={selectedReceipt}
      />
    </div>
  )
}

export default StockReceiptsTab
