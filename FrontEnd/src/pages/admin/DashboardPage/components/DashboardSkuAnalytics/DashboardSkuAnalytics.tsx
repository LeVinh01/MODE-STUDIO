
import React, { useEffect, useState } from 'react'
import { Boxes, PackageSearch, TrendingUp } from 'lucide-react'
import adminDashboardService from '@/services/api/adminDashboardService'
import { getApiErrorMessage } from '@/utils/apiError'
import { formatCurrency } from '@/utils/formatters'
import styles from './DashboardSkuAnalytics.module.scss'
import type { DashboardRange, SkuAnalyticsData, SkuAnalyticsItem, } from '@/types/adminDashboard'

interface DashboardSkuAnalyticsProps {
  range: DashboardRange
  from?: string
  to?: string
  refreshKey?: number
}

interface SkuAnalyticsResult {
  key: string
  data?: SkuAnalyticsData
  error?: string
}

const VARIANT_STATUS_LABELS: Record<SkuAnalyticsItem['variant_status'], string> = {
  active: 'Đang hoạt động',
  inactive: 'Ngừng hoạt động',
  deleted: 'Đã xóa',
}

export const DashboardSkuAnalytics: React.FC<DashboardSkuAnalyticsProps> = ({
  range,
  from,
  to,
  refreshKey = 0,
}) => {
  const [result, setResult] = useState<SkuAnalyticsResult | null>(null)

  const requestKey = `${range}-${from ?? ''}-${to ?? ''}-${refreshKey}`
  const isValidRange = range !== 'custom' || Boolean(from && to)

  const isLoading = isValidRange && result?.key !== requestKey
  const data = result?.key === requestKey ? result.data ?? null : null
  const error = result?.key === requestKey ? result.error ?? null : null

  useEffect(() => {
    if (range === 'custom' && (!from || !to)) {
      return
    }

    const controller = new AbortController()
    let ignore = false

    adminDashboardService
      .getSkuAnalytics(
        {
          range,
          from: range === 'custom' ? from : undefined,
          to: range === 'custom' ? to : undefined,
        },
        controller.signal,
      )
      .then((response) => {
        if (!ignore) {
          setResult({
            key: requestKey,
            data: response,
          })
        }
      })
      .catch((err: unknown) => {
        if (!ignore) {
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            setResult({
              key: requestKey,
              error: getApiErrorMessage(err),
            })
          }
        }
      })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [range, from, to, refreshKey, requestKey])

  return (
    <section className={styles.card} aria-label="Phân tích hiệu suất theo SKU">
      <header className={styles.header}>
        <div>
          <h3 className={styles.title}>Hiệu Suất Theo SKU</h3>
          <p className={styles.subtitle}>
            Theo dõi sản lượng bán, doanh thu và tồn kho theo từng biến thể sản phẩm
          </p>
        </div>
      </header>

      {isLoading ? (
        <div className={styles.stateMessage} role="status">
          Đang tải dữ liệu phân tích SKU...
        </div>
      ) : error ? (
        <div className={styles.stateMessage} role="alert">
          <p>{error}</p>
        </div>
      ) : !data || data.items.length === 0 ? (
        <div className={styles.stateMessage}>
          Chưa có dữ liệu bán hàng theo SKU trong khoảng thời gian này.
        </div>
      ) : (
        <>
          <div className={styles.summaryGrid}>
            <article className={styles.summaryCard}>
              <div className={styles.summaryIcon}>
                <PackageSearch size={18} />
              </div>
              <span className={styles.summaryLabel}>SKU có phát sinh bán</span>
              <strong className={styles.summaryValue}>
                {data.summary.sku_count.toLocaleString('vi-VN')}
              </strong>
            </article>

            <article className={styles.summaryCard}>
              <div className={styles.summaryIcon}>
                <Boxes size={18} />
              </div>
              <span className={styles.summaryLabel}>Tổng sản lượng đã bán</span>
              <strong className={styles.summaryValue}>
                {data.summary.units_sold.toLocaleString('vi-VN')}
              </strong>
            </article>

            <article className={styles.summaryCard}>
              <div className={styles.summaryIcon}>
                <TrendingUp size={18} />
              </div>
              <span className={styles.summaryLabel}>Tổng doanh thu</span>
              <strong className={styles.summaryValue}>
                {formatCurrency(data.summary.revenue)}
              </strong>
            </article>
          </div>

          <div className={styles.tableHeading}>
            <h4 className={styles.tableTitle}>Chi tiết hiệu suất từng SKU</h4>
            <span className={styles.itemCount}>
              {data.items.length.toLocaleString('vi-VN')} biến thể
            </span>
          </div>

          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Sản phẩm</th>
                  <th>Màu sắc</th>
                  <th>Kích thước</th>
                  <th>Trạng thái</th>
                  <th className={styles.numericCell}>Đã bán</th>
                  <th className={styles.numericCell}>Số đơn</th>
                  <th className={styles.numericCell}>Tồn kho hiện tại</th>
                  <th className={styles.numericCell}>Doanh thu</th>
                </tr>
              </thead>

              <tbody>
                {data.items.map((item) => (
                  <tr key={`${item.variant_id}-${item.sku}`}>
                    <td className={styles.skuCell}>{item.sku}</td>

                    <td className={styles.productCell}>{item.product_name}</td>

                    <td>{item.color_name || '—'}</td>

                    <td>{item.size_name || '—'}</td>

                    <td className={styles.statusCell}>
                      <span className={styles.statusBadge}>
                        {VARIANT_STATUS_LABELS[item.variant_status]}
                      </span>
                    </td>

                    <td className={styles.numericCell}>
                      {item.units_sold.toLocaleString('vi-VN')}
                    </td>

                    <td className={styles.numericCell}>
                      {item.orders_count.toLocaleString('vi-VN')}
                    </td>

                    <td className={styles.numericCell}>
                      {item.current_stock.toLocaleString('vi-VN')}
                    </td>

                    <td className={styles.revenueCell}>
                      {formatCurrency(item.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr>
                  <td colSpan={5}>Tổng cộng</td>
                  <td className={styles.numericCell}>
                    {data.summary.units_sold.toLocaleString('vi-VN')}
                  </td>
                  <td className={styles.numericCell}>—</td>
                  <td className={styles.numericCell}>—</td>
                  <td className={styles.revenueCell}>
                    {formatCurrency(data.summary.revenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

export default DashboardSkuAnalytics
