<?php

namespace App\Services;

use App\Enums\OrderStatus;
use App\Enums\PaymentStatus;
use App\Enums\ProductStatus;
use App\Models\OrderItem;
use App\Models\Product;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

class ProductRecommendationService
{
    /** Số ngày gần nhất dùng để xếp hạng "bán chạy". */
    public const SOLD_WINDOW_DAYS = 30;

    /** Ngưỡng PairScore tối thiểu để tính độ bao phủ (Coverage-Aware). */
    public const COVERAGE_PAIR_THRESHOLD = 0.50;

    /** Ngưỡng CartScore tối thiểu để giữ ứng viên đề xuất. */
    public const MIN_CART_SCORE = 0.35;

    /** Trọng số thành phần PairScore. */
    private const WEIGHT_CATEGORY = 0.35;
    private const WEIGHT_GENDER = 0.25;
    private const WEIGHT_ATTRIBUTE = 0.20;
    private const WEIGHT_PRICE = 0.20;

    /**
     * Bản đồ tương thích bổ trợ giữa các nhóm danh mục thực tế.
     *
     * @var array<string, string[]>
     */
    private const COMPLEMENTARY_SLUGS = [
        // Nữ: Áo / Áo khoác <-> Quần / Đầm + Phụ kiện
        'women-blouses'   => ['women-pants', 'women-jeans', 'dresses', 'jackets-blazers', 'women-coats', 'women-cardigans', 'bags', 'belts'],
        'women-sweaters'  => ['women-pants', 'women-jeans', 'dresses', 'jackets-blazers', 'women-coats', 'bags', 'belts'],
        'women-cardigans' => ['women-pants', 'women-jeans', 'dresses', 'women-blouses', 'bags', 'belts'],
        'jackets-blazers' => ['women-blouses', 'women-pants', 'women-jeans', 'dresses', 'bags', 'belts'],
        'women-coats'     => ['women-blouses', 'women-sweaters', 'women-pants', 'women-jeans', 'dresses', 'bags', 'belts'],
        'women-pants'     => ['women-blouses', 'women-sweaters', 'women-cardigans', 'jackets-blazers', 'women-coats', 'bags', 'belts'],
        'women-jeans'     => ['women-blouses', 'women-sweaters', 'women-cardigans', 'jackets-blazers', 'women-coats', 'bags', 'belts'],
        'dresses'         => ['jackets-blazers', 'women-coats', 'women-cardigans', 'bags', 'belts'],
        // Nam: Áo / Áo khoác <-> Quần + Phụ kiện
        'men-shirts'      => ['men-pants', 'men-jeans', 'men-jackets', 'men-coats', 'men-cardigans', 'bags', 'belts'],
        'men-sweaters'    => ['men-pants', 'men-jeans', 'men-jackets', 'men-coats', 'bags', 'belts'],
        'men-cardigans'   => ['men-shirts', 'men-pants', 'men-jeans', 'bags', 'belts'],
        'men-jackets'     => ['men-shirts', 'men-sweaters', 'men-pants', 'men-jeans', 'bags', 'belts'],
        'men-coats'       => ['men-shirts', 'men-sweaters', 'men-pants', 'men-jeans', 'bags', 'belts'],
        'men-pants'       => ['men-shirts', 'men-sweaters', 'men-cardigans', 'men-jackets', 'men-coats', 'bags', 'belts'],
        'men-jeans'       => ['men-shirts', 'men-sweaters', 'men-cardigans', 'men-jackets', 'men-coats', 'bags', 'belts'],
        // Phụ kiện: bổ trợ cho trang phục chính (không ghép đồ lót)
        'bags'            => ['women-blouses', 'women-sweaters', 'women-cardigans', 'jackets-blazers', 'women-coats', 'women-pants', 'women-jeans', 'dresses', 'men-shirts', 'men-sweaters', 'men-cardigans', 'men-jackets', 'men-coats', 'men-pants', 'men-jeans', 'belts'],
        'belts'           => ['women-blouses', 'women-sweaters', 'women-cardigans', 'jackets-blazers', 'women-coats', 'women-pants', 'women-jeans', 'dresses', 'men-shirts', 'men-sweaters', 'men-cardigans', 'men-jackets', 'men-coats', 'men-pants', 'men-jeans', 'bags'],
    ];

    /**
     * Sản phẩm bán chạy nghiêm ngặt trong SOLD_WINDOW_DAYS (30 ngày) theo múi giờ Asia/Ho_Chi_Minh.
     * - Shop Nam ('men'): men + unisex
     * - Shop Nữ ('women'): women + unisex
     * - Chung (null): tất cả giới tính
     * Không bù chéo giới tính, không fallback toàn thời gian.
     */
    public function bestSellers(?string $gender, int $limit): Collection
    {
        [$startUtc, $endUtc] = $this->resolveThirtyDayUtcWindow();

        $query = $this->baseQuery()
            ->select('products.id')
            ->addSelect(['total_sold' => $this->soldSubquery($startUtc, $endUtc)])
            ->whereExists(function ($q) use ($startUtc, $endUtc) {
                $q->selectRaw('1')
                    ->from('order_items')
                    ->join('orders', 'orders.id', '=', 'order_items.order_id')
                    ->whereColumn('order_items.product_id', 'products.id')
                    ->where('orders.status', OrderStatus::Delivered->value)
                    ->where(function ($pq) {
                        $pq->whereNull('orders.payment_status')
                            ->orWhereNotIn('orders.payment_status', [
                                PaymentStatus::RefundPending->value,
                                PaymentStatus::Refunded->value,
                            ]);
                    })
                    ->whereRaw('COALESCE(orders.paid_at, orders.updated_at) >= ?', [$startUtc])
                    ->whereRaw('COALESCE(orders.paid_at, orders.updated_at) <= ?', [$endUtc]);
            });

        if ($gender === 'men') {
            $query->whereIn('products.gender', ['men', 'unisex']);
        } elseif ($gender === 'women') {
            $query->whereIn('products.gender', ['women', 'unisex']);
        }

        $ids = $query
            ->orderByDesc('total_sold')
            ->orderByDesc('products.published_at')
            ->orderByDesc('products.id')
            ->limit($limit)
            ->pluck('products.id')
            ->all();

        return $this->loadInOrder($ids);
    }

    /**
     * Gợi ý dựa trên giỏ hàng (Content-Based + Coverage-Aware).
     * Score = 0.55 * max + 0.25 * avg + 0.20 * Coverage(PairScore >= 0.50), loại < 0.35.
     *
     * @param  int[]  $productIds
     */
    public function forCart(array $productIds, int $limit): Collection
    {
        if (empty($productIds)) {
            return collect();
        }

        $cartProducts = Product::query()
            ->with('category:id,slug,parent_id')
            ->whereIn('id', $productIds)
            ->get(['id', 'category_id', 'brand_id', 'gender', 'material', 'base_price']);

        if ($cartProducts->isEmpty()) {
            return collect();
        }

        [$startUtc, $endUtc] = $this->resolveThirtyDayUtcWindow();

        $candidates = $this->baseQuery()
            ->with('category:id,slug,parent_id')
            ->select('products.id', 'products.category_id', 'products.brand_id', 'products.gender', 'products.material', 'products.base_price', 'products.published_at')
            ->addSelect(['total_sold' => $this->soldSubquery($startUtc, $endUtc)])
            ->whereNotIn('products.id', $productIds)
            ->get();

        if ($candidates->isEmpty()) {
            return collect();
        }

        $scored = [];
        foreach ($candidates as $candidate) {
            $pairScores = [];
            foreach ($cartProducts as $cartProduct) {
                $pairScores[] = $this->computePairScore($cartProduct, $candidate);
            }

            $count = count($pairScores);
            $maxScore = max($pairScores);
            $avgScore = array_sum($pairScores) / $count;
            $covered = count(array_filter($pairScores, fn (float $s) => $s >= self::COVERAGE_PAIR_THRESHOLD));
            $coverage = $covered / $count;

            $cartScore = round(0.55 * $maxScore + 0.25 * $avgScore + 0.20 * $coverage, 6);

            if ($cartScore < self::MIN_CART_SCORE) {
                continue;
            }

            $scored[] = [
                'id'           => (int) $candidate->id,
                'cart_score'   => $cartScore,
                'total_sold'   => (int) ($candidate->total_sold ?? 0),
                'published_at' => $candidate->published_at?->getTimestamp() ?? 0,
            ];
        }

        usort($scored, function (array $a, array $b): int {
            if ($a['cart_score'] !== $b['cart_score']) {
                return $b['cart_score'] <=> $a['cart_score'];
            }
            if ($a['total_sold'] !== $b['total_sold']) {
                return $b['total_sold'] <=> $a['total_sold'];
            }
            if ($a['published_at'] !== $b['published_at']) {
                return $b['published_at'] <=> $a['published_at'];
            }
            return $b['id'] <=> $a['id'];
        });

        $ids = array_slice(array_column($scored, 'id'), 0, $limit);

        return $this->loadInOrder($ids);
    }

    /**
     * Nạp danh sách sản phẩm theo thứ tự ID truyền vào (dùng cho Guest Recently Viewed).
     * Giữ sản phẩm hết hàng (hiển thị in_stock = false), ẩn sản phẩm xóa/draft/archived/inactive-category.
     *
     * @param  int[]  $ids
     */
    public function byIds(array $ids, int $limit): Collection
    {
        if (empty($ids)) {
            return collect();
        }

        $eligibleIds = $this->visibleProductsBaseQuery()
            ->whereIn('products.id', $ids)
            ->pluck('products.id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $eligibleSet = array_flip($eligibleIds);
        $orderedIds = [];
        foreach ($ids as $id) {
            if (isset($eligibleSet[(int) $id])) {
                $orderedIds[] = (int) $id;
                if (count($orderedIds) >= $limit) {
                    break;
                }
            }
        }

        return $this->loadInOrder($orderedIds);
    }

    /**
     * Query nền cho sản phẩm đủ điều kiện bán (Cart Recommendations & Best Sellers).
     */
    public function baseQuery(): Builder
    {
        return $this->visibleProductsBaseQuery()
            ->whereHas('variants', fn ($q) => $q
                ->where('is_active', true)
                ->where('stock_quantity', '>', 0));
    }

    /**
     * Query nền cho sản phẩm được phép hiển thị (bao gồm sản phẩm hết hàng cho Recently Viewed).
     */
    public function visibleProductsBaseQuery(): Builder
    {
        return Product::query()
            ->where('products.status', ProductStatus::Active)
            ->where('products.published_at', '<=', now())
            ->whereHas('category', fn ($q) => $q->where('is_active', true));
    }

    /**
     * @return array{0: Carbon, 1: Carbon}
     */
    private function resolveThirtyDayUtcWindow(): array
    {
        $nowVn = Carbon::now('Asia/Ho_Chi_Minh');
        $startUtc = $nowVn->copy()->subDays(self::SOLD_WINDOW_DAYS - 1)->startOfDay()->setTimezone('UTC');
        $endUtc = $nowVn->copy()->endOfDay()->setTimezone('UTC');

        return [$startUtc, $endUtc];
    }

    private function soldSubquery(Carbon $startUtc, Carbon $endUtc)
    {
        return OrderItem::query()
            ->selectRaw('COALESCE(SUM(order_items.quantity), 0)')
            ->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->whereColumn('order_items.product_id', 'products.id')
            ->where('orders.status', OrderStatus::Delivered->value)
            ->where(function ($pq) {
                $pq->whereNull('orders.payment_status')
                    ->orWhereNotIn('orders.payment_status', [
                        PaymentStatus::RefundPending->value,
                        PaymentStatus::Refunded->value,
                    ]);
            })
            ->whereRaw('COALESCE(orders.paid_at, orders.updated_at) >= ?', [$startUtc])
            ->whereRaw('COALESCE(orders.paid_at, orders.updated_at) <= ?', [$endUtc]);
    }

    private function computePairScore(Product $cartProduct, Product $candidate): float
    {
        $weightedSum = 0.0;
        $activeWeight = 0.0;

        // 1. Category Compatibility (luôn khả dụng)
        $cScore = $this->categoryCompatibility($cartProduct, $candidate);
        $weightedSum += self::WEIGHT_CATEGORY * $cScore;
        $activeWeight += self::WEIGHT_CATEGORY;

        // 2. Gender Compatibility
        $cartGender = $cartProduct->getRawOriginal('gender');
        $candGender = $candidate->getRawOriginal('gender');
        if ($cartGender !== null && $cartGender !== '' && $candGender !== null && $candGender !== '') {
            $gScore = $this->genderCompatibility((string) $cartGender, (string) $candGender);
            $weightedSum += self::WEIGHT_GENDER * $gScore;
            $activeWeight += self::WEIGHT_GENDER;
        }

        // 3. Attribute Similarity (brand_id & material tiếng Việt có dấu)
        $aScore = $this->attributeSimilarity($cartProduct, $candidate);
        if ($aScore !== null) {
            $weightedSum += self::WEIGHT_ATTRIBUTE * $aScore;
            $activeWeight += self::WEIGHT_ATTRIBUTE;
        }

        // 4. Price Proximity (an toàn với null, 0, âm)
        $cartPrice = $cartProduct->base_price;
        $candPrice = $candidate->base_price;
        if ($cartPrice !== null && $candPrice !== null && $cartPrice > 0 && $candPrice > 0) {
            $pScore = max(0.0, 1.0 - abs($candPrice - $cartPrice) / $cartPrice);
            $weightedSum += self::WEIGHT_PRICE * $pScore;
            $activeWeight += self::WEIGHT_PRICE;
        }

        return $activeWeight > 0 ? ($weightedSum / $activeWeight) : 0.0;
    }

    private function categoryCompatibility(Product $cartProduct, Product $candidate): float
    {
        if ((int) $cartProduct->category_id === (int) $candidate->category_id) {
            return 1.0;
        }

        $cartSlug = $cartProduct->category?->slug;
        $candSlug = $candidate->category?->slug;

        if ($cartSlug && $candSlug && isset(self::COMPLEMENTARY_SLUGS[$cartSlug])) {
            if (in_array($candSlug, self::COMPLEMENTARY_SLUGS[$cartSlug], true)) {
                return 0.8;
            }
        }

        $cartParent = $cartProduct->category?->parent_id;
        $candParent = $candidate->category?->parent_id;
        if ($cartParent !== null && $candParent !== null && (int) $cartParent === (int) $candParent) {
            return 0.4;
        }

        return 0.0;
    }

    private function genderCompatibility(string $cartGender, string $candGender): float
    {
        if ($cartGender === $candGender) {
            return 1.0;
        }
        if ($cartGender === 'unisex' || $candGender === 'unisex') {
            return 0.7;
        }
        return 0.0;
    }

    private function attributeSimilarity(Product $cartProduct, Product $candidate): ?float
    {
        $parts = [];

        if ($cartProduct->brand_id !== null && $candidate->brand_id !== null) {
            $parts[] = ((int) $cartProduct->brand_id === (int) $candidate->brand_id) ? 1.0 : 0.0;
        }

        $cartTokens = $this->tokenizeMaterial($cartProduct->material);
        $candTokens = $this->tokenizeMaterial($candidate->material);
        if (!empty($cartTokens) && !empty($candTokens)) {
            $intersection = count(array_intersect($cartTokens, $candTokens));
            $union = count(array_unique(array_merge($cartTokens, $candTokens)));
            $parts[] = $union > 0 ? ($intersection / $union) : 0.0;
        }

        if (empty($parts)) {
            return null;
        }

        return array_sum($parts) / count($parts);
    }

    /**
     * Tách token tiếng Việt có dấu cho material.
     *
     * @return string[]
     */
    private function tokenizeMaterial(?string $material): array
    {
        if ($material === null) {
            return [];
        }

        $normalized = mb_strtolower(trim($material), 'UTF-8');
        if ($normalized === '') {
            return [];
        }

        $rawTokens = preg_split('/[,\s\/;|+\-]+/u', $normalized) ?: [];
        $tokens = array_values(array_unique(array_filter($rawTokens, fn ($t) => $t !== '')));

        return $tokens;
    }

    /**
     * Nạp sản phẩm đầy đủ quan hệ cho ProductListResource, giữ nguyên thứ tự $ids.
     *
     * @param  int[]  $ids
     */
    public function loadInOrder(array $ids): Collection
    {
        if (empty($ids)) {
            return collect();
        }

        $products = Product::query()
            ->whereIn('id', $ids)
            ->with([
                'category',
                'brand',
                'coverImage',
                'mainImage',
                'images',
                'variants' => fn ($q) => $q->where('is_active', true)->with('color'),
            ])
            ->get()
            ->keyBy('id');

        return collect($ids)
            ->map(fn ($id) => $products->get($id))
            ->filter()
            ->values();
    }
}
