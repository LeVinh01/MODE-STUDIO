import type {
  AdminStockReceipt,
  AdminStockReceiptItem,
  ApiAdminStockReceipt,
  ApiAdminStockReceiptItem,
} from '@/types/adminStockReceipt'

/**
 * Chuyển đổi ApiAdminStockReceiptItem (snake_case) sang AdminStockReceiptItem (camelCase)
 */
export const mapApiAdminStockReceiptItemToAdminStockReceiptItem = (
  item: ApiAdminStockReceiptItem,
): AdminStockReceiptItem => {
  const quantity = Number(item.quantity) || 0
  const unitCost = Number(item.unit_cost) || 0
  const lineTotal =
    typeof item.line_total === 'number' && !isNaN(item.line_total)
      ? item.line_total
      : quantity * unitCost

  return {
    id: item.id,
    variantId: item.variant_id,
    productName: item.product_name,
    sku: item.sku,
    colorName: item.color_name,
    sizeName: item.size_name,
    quantity,
    unitCost,
    lineTotal,
  }
}

/**
 * Chuyển đổi ApiAdminStockReceipt (snake_case) sang AdminStockReceipt (camelCase)
 * Tự tính totalQuantity và totalAmount từ mảng items vì Backend không trả sẵn.
 */
export const mapApiAdminStockReceiptToAdminStockReceipt = (
  receipt: ApiAdminStockReceipt,
): AdminStockReceipt => {
  const items = (receipt.items || []).map(
    mapApiAdminStockReceiptItemToAdminStockReceiptItem,
  )

  const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0)
  const totalAmount = items.reduce((sum, item) => sum + item.lineTotal, 0)

  return {
    id: receipt.id,
    receiptCode: receipt.receipt_code,
    supplierName: receipt.supplier_name,
    note: receipt.note ?? null,
    creator: receipt.creator
      ? {
          id: receipt.creator.id,
          fullName: receipt.creator.full_name,
          email: receipt.creator.email,
          role: receipt.creator.role,
        }
      : null,
    itemsCount:
      typeof receipt.items_count === 'number'
        ? receipt.items_count
        : items.length,
    items,
    totalQuantity,
    totalAmount,
    createdAt: receipt.created_at ?? null,
  }
}
