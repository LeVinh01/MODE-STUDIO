export type ShopContextGender = 'women' | 'men'

const SHOP_CONTEXT_KEY = 'mode_studio_shop_context'

export function getShopContext(): ShopContextGender | null {
  try {
    const raw = sessionStorage.getItem(SHOP_CONTEXT_KEY)
    if (raw === 'women' || raw === 'men') {
      return raw
    }
    return null
  } catch {
    return null
  }
}

export function setShopContext(context: ShopContextGender | null): void {
  try {
    if (context === 'women' || context === 'men') {
      sessionStorage.setItem(SHOP_CONTEXT_KEY, context)
    } else {
      sessionStorage.removeItem(SHOP_CONTEXT_KEY)
    }
  } catch {
    // Bỏ qua lỗi quota/privacy mode
  }
}
