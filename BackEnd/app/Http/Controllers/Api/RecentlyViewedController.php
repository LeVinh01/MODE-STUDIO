<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ProductListResource;
use App\Models\Product;
use App\Models\RecentlyViewedProduct;
use App\Services\ProductRecommendationService;
use Carbon\Carbon;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

class RecentlyViewedController extends Controller
{
    public const MAX_HISTORY_ITEMS = 20;

    /**
     * Lấy danh sách sản phẩm đã xem gần đây của tài khoản đang đăng nhập.
     * GET /api/recently-viewed?limit=8
     */
    public function index(Request $request, ProductRecommendationService $service): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'limit' => ['nullable', 'integer', 'min:1', 'max:20'],
        ]);

        $limit = (int) ($validated['limit'] ?? 8);
        $userId = (int) $request->user()->id;

        $orderedIds = RecentlyViewedProduct::query()
            ->where('user_id', $userId)
            ->orderByDesc('viewed_at')
            ->orderByDesc('id')
            ->limit(self::MAX_HISTORY_ITEMS)
            ->pluck('product_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $products = $service->byIds($orderedIds, $limit);

        return ProductListResource::collection($products);
    }

    /**
     * Ghi nhận hoặc cập nhật thời điểm xem một sản phẩm cho tài khoản hiện tại.
     * POST /api/recently-viewed
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'exists:products,id'],
        ]);

        $userId = (int) $request->user()->id;
        $productId = (int) $validated['product_id'];
        $now = now();

        DB::transaction(function () use ($userId, $productId, $now): void {
            $this->upsertRecord($userId, $productId, $now, useMax: false);
            $this->trimHistory($userId);
        }, attempts: 3);

        return response()->json([
            'message' => 'Đã ghi nhận sản phẩm đã xem.',
        ]);
    }

    /**
     * Gộp lịch sử Guest từ localStorage vào lịch sử tài khoản.
     * POST /api/recently-viewed/merge
     */
    public function merge(Request $request, ProductRecommendationService $service): JsonResponse
    {
        $validated = $request->validate([
            'items'              => ['required', 'array', 'max:20'],
            'items.*.product_id' => ['required', 'integer', 'min:1'],
            'items.*.viewed_at'  => ['required', 'date'],
            'limit'              => ['nullable', 'integer', 'min:1', 'max:20'],
        ]);

        $userId = (int) $request->user()->id;
        $limit = (int) ($validated['limit'] ?? 8);
        $now = Carbon::now('UTC');

        // 1. Chuẩn hóa timestamp (chặn tương lai) & deduplicate theo product_id
        $deduped = [];
        foreach ($validated['items'] as $item) {
            $pid = (int) $item['product_id'];
            $parsed = Carbon::parse($item['viewed_at'])->setTimezone('UTC');
            $normalized = $parsed->greaterThan($now) ? $now->copy() : $parsed;

            if (!isset($deduped[$pid]) || $normalized->greaterThan($deduped[$pid])) {
                $deduped[$pid] = $normalized;
            }
        }

        // Lọc chỉ các product_id còn tồn tại (chưa hard-delete) trong bảng products
        $existingProductIds = Product::withTrashed()
            ->whereIn('id', array_keys($deduped))
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $validSet = array_flip($existingProductIds);

        DB::transaction(function () use ($userId, $deduped, $validSet): void {
            // Khóa các dòng hiện có của user để tránh race condition khi nhiều request đồng thời
            RecentlyViewedProduct::query()
                ->where('user_id', $userId)
                ->lockForUpdate()
                ->get(['id']);

            foreach ($deduped as $productId => $normalizedViewedAt) {
                if (!isset($validSet[$productId])) {
                    continue;
                }
                $this->upsertRecord($userId, $productId, $normalizedViewedAt, useMax: true);
            }

            $this->trimHistory($userId);
        }, attempts: 3);

        $orderedIds = RecentlyViewedProduct::query()
            ->where('user_id', $userId)
            ->orderByDesc('viewed_at')
            ->orderByDesc('id')
            ->limit(self::MAX_HISTORY_ITEMS)
            ->pluck('product_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $products = $service->byIds($orderedIds, $limit);

        return response()->json([
            'message' => 'Đồng bộ lịch sử xem thành công.',
            'data'    => ProductListResource::collection($products)->resolve($request),
        ]);
    }

    private function upsertRecord(int $userId, int $productId, Carbon $incomingViewedAt, bool $useMax): void
    {
        $existing = RecentlyViewedProduct::query()
            ->where('user_id', $userId)
            ->where('product_id', $productId)
            ->lockForUpdate()
            ->first();

        if ($existing) {
            $nextViewedAt = $useMax && $existing->viewed_at && $existing->viewed_at->greaterThan($incomingViewedAt)
                ? $existing->viewed_at
                : $incomingViewedAt;

            $existing->update(['viewed_at' => $nextViewedAt]);
            return;
        }

        try {
            RecentlyViewedProduct::create([
                'user_id'    => $userId,
                'product_id' => $productId,
                'viewed_at'  => $incomingViewedAt,
            ]);
        } catch (UniqueConstraintViolationException) {
            $raced = RecentlyViewedProduct::query()
                ->where('user_id', $userId)
                ->where('product_id', $productId)
                ->first();

            if ($raced) {
                $nextViewedAt = $useMax && $raced->viewed_at && $raced->viewed_at->greaterThan($incomingViewedAt)
                    ? $raced->viewed_at
                    : $incomingViewedAt;
                $raced->update(['viewed_at' => $nextViewedAt]);
            }
        }
    }

    private function trimHistory(int $userId): void
    {
        $keepIds = RecentlyViewedProduct::query()
            ->where('user_id', $userId)
            ->orderByDesc('viewed_at')
            ->orderByDesc('id')
            ->limit(self::MAX_HISTORY_ITEMS)
            ->pluck('id')
            ->all();

        if (!empty($keepIds)) {
            RecentlyViewedProduct::query()
                ->where('user_id', $userId)
                ->whereNotIn('id', $keepIds)
                ->delete();
        }
    }
}
