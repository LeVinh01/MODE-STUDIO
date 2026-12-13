import { beforeEach, describe, expect, it } from 'vitest'
import { getShopContext, setShopContext } from './shopContextStorage'

describe('shopContextStorage', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('stores and retrieves women and men contexts and clears on null', () => {
    expect(getShopContext()).toBeNull()

    setShopContext('women')
    expect(getShopContext()).toBe('women')

    setShopContext('men')
    expect(getShopContext()).toBe('men')

    setShopContext(null)
    expect(getShopContext()).toBeNull()
  })

  it('ignores invalid sessionStorage values', () => {
    sessionStorage.setItem('mode_studio_shop_context', 'kids')
    expect(getShopContext()).toBeNull()
  })
})
