<?php

namespace App\Http\Controllers\Api;

use App\Enums\OrderStatus;
use App\Enums\ProductStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\ProductIndexRequest;
use App\Http\Requests\ProductSuggestionRequest;
use App\Http\Resources\ProductDetailResource;
use App\Http\Resources\ProductListResource;
use App\Http\Resources\ProductSuggestionResource;
use App\Models\Brand;
use App\Models\Category;
use App\Models\OrderItem;
use App\Models\Product;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use App\Services\ProductRecommendationService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ProductController extends Controller
{
    public function index(ProductIndexRequest $request): AnonymousResourceCollection
    {
        $query = Product::query()
            ->where('status', ProductStatus::Active)
            ->where('published_at', '<=', now())
            ->with([
                'category',
                'brand',
                'coverImage',
                'mainImage',
                'images',
                'variants' => fn($q) => $q->where('is_active', true)->with('color'),
            ]);

        // 1. Filter theo category slug (hỗ trợ 1 slug hoặc nhiều slug phân tách bằng dấu phẩy, gồm cả sub-categories)
        if ($request->filled('category')) {
            $catParam = (string) $request->input('category');
            $slugs = array_filter(array_map('trim', explode(',', $catParam)));

            if (!empty($slugs)) {
                $categories = Category::whereIn('slug', $slugs)->get();

                if ($categories->isNotEmpty()) {
                    $catIds = $categories->pluck('id')->all();
                    $childIds = Category::whereIn('parent_id', $catIds)->pluck('id')->all();
                    $allCategoryIds = array_unique(array_merge($catIds, $childIds));
                    $query->whereIn('category_id', $allCategoryIds);
                } else {
                    // Nếu không có slug nào tồn tại, trả về rỗng
                    $query->whereRaw('1 = 0');
                }
            }
        }

        // 2. Filter theo brand slug
        if ($request->filled('brand')) {
            $brandSlug = $request->input('brand');
            $brand = Brand::where('slug', $brandSlug)->first();

            if ($brand) {
                $query->where('brand_id', $brand->id);
            } else {
                $query->whereRaw('1 = 0');
            }
        }

        // 3. Filter theo color IDs
        if ($request->filled('color')) {
            $colorIds = $request->input('color_ids', []);
            if (!empty($colorIds)) {
                $query->whereHas('variants', function ($q) use ($colorIds) {
                    $q->where('is_active', true)
                      ->whereIn('color_id', $colorIds);
                });
            }
        }

        // 4. Filter theo size IDs
        if ($request->filled('size')) {
            $sizeIds = $request->input('size_ids', []);
            if (!empty($sizeIds)) {
                $query->whereHas('variants', function ($q) use ($sizeIds) {
                    $q->where('is_active', true)
                      ->whereIn('size_id', $sizeIds);
                });
            }
        }

        // 5. Filter theo khoảng giá (min_price, max_price)
        if ($request->filled('min_price')) {
            $query->where('base_price', '>=', (int) $request->input('min_price'));
        }
        if ($request->filled('max_price')) {
            $query->where('base_price', '<=', (int) $request->input('max_price'));
        }

        // 6. Filter theo gender
        if ($request->filled('gender')) {
            $query->where('gender', $request->input('gender'));
        }

        // 7. Tìm theo từ khóa search (hoặc q làm dự phòng) - Chỉ tìm kiếm theo TÊN sản phẩm
        $rawSearch = $request->input('search', $request->input('q'));
        $search = is_string($rawSearch) ? trim($rawSearch) : '';
        if (mb_strlen($search) > 150) {
            $search = mb_substr($search, 0, 150);
        }

        if ($search !== '') {
            $this->applyNameSearch($query, $search);
        }

        // 8. Filter featured
        if ($request->has('featured')) {
            $query->where('is_featured', $request->boolean('featured'));
        }

        // 9. Sắp xếp (sort) kèm tiêu chí phụ id DESC để ổn định phân trang
        $hasCustomSort = $request->filled('sort');
        $sort = $request->input('sort', 'newest');

        if ($hasCustomSort) {
            match ($sort) {
                'price_asc'    => $query->orderBy('base_price', 'asc'),
                'price_desc'   => $query->orderBy('base_price', 'desc'),
                'best_selling' => (function () use ($query) {
                    $cutoff = Carbon::now()->subDays(90);
                    $query->select('products.*')
                        ->addSelect([
                            'total_sold' => OrderItem::selectRaw('COALESCE(SUM(order_items.quantity), 0)')
                                ->join('orders', 'orders.id', '=', 'order_items.order_id')
                                ->whereColumn('order_items.product_id', 'products.id')
                                ->where('orders.status', '!=', OrderStatus::Cancelled->value)
                                ->where('orders.created_at', '>=', $cutoff),
                        ])
                        ->orderBy('total_sold', 'desc');
                })(),
                default        => $query->orderBy('published_at', 'desc'),
            };
        } else {
            // Nếu có từ khóa tìm kiếm và khách không chọn sắp xếp riêng:
            // Ưu tiên sản phẩm có tên chứa từ khóa tìm kiếm trước
            if ($search !== '') {
                $escapedSearch = strtr($search, [
                    '!' => '!!',
                    '%' => '!%',
                    '_' => '!_',
                ]);
                $searchPattern = "%{$escapedSearch}%";
                $query->orderByRaw("CASE WHEN name LIKE ? ESCAPE '!' THEN 0 ELSE 1 END", [$searchPattern]);
            }
            $query->orderBy('published_at', 'desc');
        }
        $query->orderBy('id', 'desc');

        // 10. Phân trang
        $perPage = (int) $request->input('per_page', 12);
        $products = $query->paginate($perPage);

        return ProductListResource::collection($products);
    }

    public function show(string $slug): ProductDetailResource|JsonResponse
    {
        $product = Product::query()
            ->where('slug', $slug)
            ->where('status', ProductStatus::Active)
            ->where('published_at', '<=', now())
            ->with([
                'category',
                'brand',
                'coverImage',
                'mainImage',
                'images' => fn($q) => $q->orderByDesc('is_main')->orderBy('sort_order', 'asc')->orderBy('id', 'asc'),
                'variants' => fn($q) => $q->where('is_active', true)->with(['color', 'size']),
            ])
            ->first();

        if (!$product) {
            return response()->json([
                'message' => 'Sản phẩm không tồn tại.',
            ], 404);
        }

        return new ProductDetailResource($product);
    }

    /**
     * Gợi ý tìm kiếm sản phẩm nhanh theo tên (live suggestions)
     * Trả về tối đa 6 sản phẩm (id, name, slug, thumbnail, price)
     */
    public function suggestions(ProductSuggestionRequest $request): AnonymousResourceCollection
    {
        $q = trim((string) $request->input('q'));
        if (mb_strlen($q) > 150) {
            $q = mb_substr($q, 0, 150);
        }

        $query = Product::query()
            ->where('status', ProductStatus::Active)
            ->where('published_at', '<=', now())
            ->with([
                'coverImage',
                'mainImage',
                'images' => fn($imgQuery) => $imgQuery->orderByDesc('is_main')->orderBy('sort_order', 'asc')->orderBy('id', 'asc'),
            ]);

        $this->applyNameSearch($query, $q);

        // Ưu tiên sản phẩm có tên chứa toàn bộ chuỗi tìm kiếm lên trước
        $escaped = strtr($q, [
            '!' => '!!',
            '%' => '!%',
            '_' => '!_',
        ]);
        $searchPattern = "%{$escaped}%";
        $query->orderByRaw("CASE WHEN name LIKE ? ESCAPE '!' THEN 0 ELSE 1 END", [$searchPattern])
            ->orderBy('published_at', 'desc')
            ->orderBy('id', 'desc');

        $products = $query->take(6)->get();

        return ProductSuggestionResource::collection($products);
    }

    /**
     * Sản phẩm bán chạy (công khai). Lọc theo giới tính nếu có.
     * GET /api/products/best-sellers?gender=women|men&limit=8
     */
    public function bestSellers(Request $request, ProductRecommendationService $service): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'gender' => ['nullable', 'string', Rule::in(['women', 'men'])],
            'limit'  => ['nullable', 'integer', 'min:1', 'max:12'],
        ]);

        $products = $service->bestSellers(
            $validated['gender'] ?? null,
            (int) ($validated['limit'] ?? 8),
        );

        return ProductListResource::collection($products);
    }

    /**
     * Gợi ý dựa trên giỏ hàng (công khai, dùng được cho giỏ khách vãng lai).
     * GET /api/products/recommendations?product_ids=1,2,3&limit=8
     */
    public function recommendations(Request $request, ProductRecommendationService $service): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'product_ids' => ['nullable', 'string', 'max:200'],
            'limit'       => ['nullable', 'integer', 'min:1', 'max:12'],
        ]);

        $ids = collect(explode(',', (string) ($validated['product_ids'] ?? '')))
            ->map(fn ($v) => (int) trim($v))
            ->filter(fn ($v) => $v > 0)
            ->unique()
            ->take(20)
            ->values()
            ->all();

        $limit = (int) ($validated['limit'] ?? 8);

        if (empty($ids)) {
            return ProductListResource::collection(collect());
        }

        return ProductListResource::collection($service->forCart($ids, $limit));
    }

    /**
     * Lấy danh sách sản phẩm theo thứ tự IDs (dùng cho Guest Recently Viewed).
     * GET /api/products/by-ids?ids=1,2,3&limit=8
     */
    public function byIds(Request $request, ProductRecommendationService $service): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'ids'   => ['required', 'string', 'max:200'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:20'],
        ]);

        $ids = collect(explode(',', (string) $validated['ids']))
            ->map(fn ($v) => (int) trim($v))
            ->filter(fn ($v) => $v > 0)
            ->unique()
            ->take(20)
            ->values()
            ->all();

        $limit = (int) ($validated['limit'] ?? 8);

        return ProductListResource::collection($service->byIds($ids, $limit));
    }

    /**
     * Áp dụng tìm kiếm theo TÊN sản phẩm (name only, không phân biệt hoa thường, khớp từng phần)
     * Có hỗ trợ tách từ (tối đa 5 từ), mở rộng d -> đ và escape các ký tự đặc biệt LIKE (!, %, _)
     */
    protected function applyNameSearch($query, string $search): void
    {
        $words = array_values(array_filter(preg_split('/\s+/u', $search), fn($w) => $w !== ''));
        $words = array_slice($words, 0, 5);

        if (empty($words)) {
            return;
        }

        $query->where(function ($q) use ($words) {
            foreach ($words as $word) {
                // Tạo các biến thể cho từ khóa:
                // Mở rộng d -> đ: chỉ khi từ khóa có 'd'/'D' mà KHÔNG có 'đ'/'Đ'
                // Giữ nguyên từ gốc (OR thêm biến thể); KHÔNG thay ngược đ -> d
                $variants = [$word];
                $hasD = (mb_stripos($word, 'd') !== false);
                $hasDWithStroke = (mb_stripos($word, 'đ') !== false);

                if ($hasD && !$hasDWithStroke) {
                    $dVariant = str_ireplace('d', 'đ', $word);
                    if ($dVariant !== $word && !in_array($dVariant, $variants, true)) {
                        $variants[] = $dVariant;
                    }
                }

                // Mỗi từ khóa (gồm các biến thể) phải khớp cột name
                $q->where(function ($subQuery) use ($variants) {
                    foreach ($variants as $idx => $variant) {
                        $escaped = strtr($variant, [
                            '!' => '!!',
                            '%' => '!%',
                            '_' => '!_',
                        ]);
                        $pattern = "%{$escaped}%";

                        $clause = ($idx === 0) ? 'whereRaw' : 'orWhereRaw';
                        $subQuery->$clause("name LIKE ? ESCAPE '!'", [$pattern]);
                    }
                });
            }
        });
    }
}
