import React, { useEffect, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import {
  HeroVideoBanner,
  CategoryIconGrid,
  ProductRow,
} from '@/components/storefront'
import {
  GENDER_HOME_CONFIG,
  type HomeGender,
} from '@/config/homeSections'
import { setShopContext } from '@/utils/shopContextStorage'
import styles from './HomePage.module.scss'

export const HomePage: React.FC = () => {
  const location = useLocation()

  const gender: HomeGender = useMemo(() => {
    if (location.pathname === '/nam' || location.pathname.startsWith('/nam/')) {
      return 'men'
    }
    return 'women'
  }, [location.pathname])

  useEffect(() => {
    setShopContext(gender)
  }, [gender])

  const genderConfig = GENDER_HOME_CONFIG[gender]

  return (
    <div className={styles.homePage} key={gender}>
      {/* S1: Hero Banner riêng cho từng giới tính */}
      <HeroVideoBanner config={genderConfig.hero} />

      {/* S2: Category Grid hiện tại */}
      <CategoryIconGrid
        config={genderConfig.categoryGrid}
        gender={gender}
      />

      {/* S3: Các hàng sản phẩm hiện tại */}
      {genderConfig.productRows.map((row) => (
        <ProductRow
          key={`${gender}-${row.title}`}
          categorySlugs={row.categorySlugs}
          title={row.title}
          viewAllHref={row.viewAllHref}
        />
      ))}
    </div>
  )
}

export default HomePage