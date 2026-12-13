<?php

namespace App\Services;

use App\Enums\OrderStatus;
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

    /**
     * Sản phẩm bán chạy, có thể lọc theo giới tính.
     * Nếu lọc giới tính mà không đủ thì bù bằng sản phẩm bán chạy chung.
     */
    public function bestSellers(?string $gender, int $limit): Collection
    {
        $scope = fn (Builder $q) => $gender ? $q->where('gender', $gender) : $q;

        $ids = $this->rankedIds($scope, $limit, []);

        if ($gender && count($ids) < $limit) {
            $ids = array_merge(
                $ids,
                $this->rankedIds(fn (Builder $q) => $q, $limit - count($ids), $ids)
            );
        }

        return $this->loadInOrder($ids);
    }

    /**
     * Gợi ý theo giỏ hàng: cùng loại -> cùng giới tính -> bán chạy chung.
     * Luôn loại các sản phẩm đã có trong giỏ.
     *
     * @param  int[]  $productIds
     */
    public function forCart(array $productIds, int $limit): Collection
    {
        $cartProducts = Product::query()
            ->whereIn('id', $productIds)
            ->get(['id', 'category_id', 'gender']);

        $categoryIds = $cartProducts->pluck('category_id')->filter()->unique()->values()->all();

        // Dùng giá trị thô của cột để không phụ thuộc việc gender có cast sang enum hay không
        $gender = $cartProducts
            ->map(fn (Product $p) => $p->getRawOriginal('gender'))
            ->filter()
            ->countBy()
            ->sortDesc()
            ->keys()
            ->first();

        $tiers = [
            fn (Builder $q) => $categoryIds ? $q->whereIn('category_id', $categoryIds) : $q->whereRaw('1 = 0'),
            fn (Builder $q) => $gender ? $q->where('gender', $gender) : $q->whereRaw('1 = 0'),
            fn (Builder $q) => $q,
        ];

        $picked = [];
        foreach ($tiers as $scope) {
            $need = $limit - count($picked);
            if ($need <= 0) {
                break;
            }
            $picked = array_merge(
                $picked,
                $this->rankedIds($scope, $need, array_merge($productIds, $picked))
            );
        }

        return $this->loadInOrder($picked);
    }

    /**
     * Trả về id sản phẩm theo thứ tự bán chạy.
     * Lượt 1: bán trong SOLD_WINDOW_DAYS ngày gần nhất (chỉ đơn đã giao).
     * Lượt 2: toàn thời gian, bán chạy trước rồi đến sản phẩm mới nhất.
     *
     * @param  callable(Builder): mixed  $scope
     * @param  int[]  $exclude
     * @return int[]
     */
    private function rankedIds(callable $scope, int $limit, array $exclude): array
    {
        $picked = [];

        foreach ([now()->subDays(self::SOLD_WINDOW_DAYS), null] as $since) {
            $need = $limit - count($picked);
            if ($need <= 0) {
                break;
            }

            $query = $this->baseQuery()
                ->select('products.id')
                ->addSelect(['total_sold' => $this->soldSubquery($since)])
                ->whereNotIn('products.id', array_merge($exclude, $picked));

            // Lượt 1 chỉ lấy sản phẩm thực sự có bán trong khoảng thời gian
            if ($since !== null) {
                $query->whereExists(function ($q) use ($since) {
                    $q->selectRaw('1')
                        ->from('order_items')
                        ->join('orders', 'orders.id', '=', 'order_items.order_id')
                        ->whereColumn('order_items.product_id', 'products.id')
                        ->where('orders.status', OrderStatus::Delivered->value)
                        ->where('orders.created_at', '>=', $since);
                });
            }

            $scope($query);

            $ids = $query
                ->orderByDesc('total_sold')
                ->orderByDesc('published_at')
                ->orderByDesc('id')
                ->limit($need)
                ->get()
                ->pluck('id')
                ->all();

            $picked = array_merge($picked, $ids);
        }

        return $picked;
    }

    /** Sản phẩm đang bán: đã xuất bản và còn ít nhất một biến thể còn hàng. */
    private function baseQuery(): Builder
    {
        return Product::query()
            ->where('status', ProductStatus::Active)
            ->where('published_at', '<=', now())
            ->whereHas('variants', fn ($q) => $q
                ->where('is_active', true)
                ->where('stock_quantity', '>', 0));
    }

    private function soldSubquery(?Carbon $since)
    {
        return OrderItem::query()
            ->selectRaw('COALESCE(SUM(order_items.quantity), 0)')
            ->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->whereColumn('order_items.product_id', 'products.id')
            ->where('orders.status', OrderStatus::Delivered->value)
            ->when($since, fn ($q) => $q->where('orders.created_at', '>=', $since));
    }

    /**
     * Nạp sản phẩm đầy đủ quan hệ cho ProductListResource, giữ nguyên thứ tự $ids.
     *
     * @param  int[]  $ids
     */
    private function loadInOrder(array $ids): Collection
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