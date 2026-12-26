<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\AdminStockReceiptCsvRequest;
use App\Http\Requests\Admin\AdminStockReceiptRequest;
use App\Http\Resources\Admin\AdminStockReceiptResource;
use App\Models\StockReceipt;
use App\Services\StockReceiptService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class AdminStockReceiptController extends Controller
{
    public function __construct(
        private readonly StockReceiptService $stockReceiptService,
    ) {}

    /**
     * Danh sách phiếu nhập kho.
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $perPage = min(
            max((int) $request->input('per_page', 15), 1),
            100
        );

        $receipts = StockReceipt::query()
            ->with(['creator', 'items'])
            ->withCount('items')
            ->orderByDesc('id')
            ->paginate($perPage);

        return AdminStockReceiptResource::collection($receipts);
    }

    /**
     * Tạo phiếu nhập và cập nhật tồn kho (nhập thủ công).
     */
    public function store(AdminStockReceiptRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $idempotencyKey = $validated['idempotency_key']
            ?? $request->header('Idempotency-Key');

        $result = $this->stockReceiptService->createReceipt(
            creator: $request->user(),
            supplierName: $validated['supplier_name'],
            note: $validated['note'] ?? null,
            items: $validated['items'],
            idempotencyKey: is_string($idempotencyKey) ? $idempotencyKey : null,
        );

        return (new AdminStockReceiptResource($result['receipt']))
            ->response()
            ->setStatusCode($result['is_duplicate'] ? 200 : 201);
    }

    /**
     * Xem trước và kiểm tra file CSV nhập kho (chỉ đọc, không ghi DB).
     */
    public function previewCsv(AdminStockReceiptCsvRequest $request): JsonResponse
    {
        $parsed = $this->stockReceiptService->parseAndValidateCsv(
            $request->file('file'),
        );

        return response()->json([
            'data' => $parsed,
        ], 200);
    }

    /**
     * Nhập phiếu kho từ file CSV.
     * Nếu có bất kỳ dòng nào không hợp lệ -> trả 422, không cộng tồn một phần.
     */
    public function importCsv(AdminStockReceiptCsvRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $idempotencyKey = $validated['idempotency_key']
            ?? $request->header('Idempotency-Key');

        $parsed = $this->stockReceiptService->parseAndValidateCsv(
            $request->file('file'),
        );

        if (!empty($parsed['errors'])) {
            return response()->json([
                'message' => 'File CSV có dữ liệu không hợp lệ. Vui lòng sửa toàn bộ lỗi trước khi nhập kho.',
                'errors' => $parsed['errors'],
                'summary' => $parsed['summary'],
            ], 422);
        }

        $items = array_map(
            static fn (array $item) => [
                'variant_id' => (int) $item['variant_id'],
                'quantity' => (int) $item['quantity'],
                'unit_cost' => (int) $item['unit_cost'],
            ],
            $parsed['valid_items'],
        );

        $result = $this->stockReceiptService->createReceipt(
            creator: $request->user(),
            supplierName: $validated['supplier_name'],
            note: $validated['note'] ?? null,
            items: $items,
            idempotencyKey: is_string($idempotencyKey) ? $idempotencyKey : null,
        );

        return (new AdminStockReceiptResource($result['receipt']))
            ->response()
            ->setStatusCode($result['is_duplicate'] ? 200 : 201);
    }

    /**
     * Chi tiết một phiếu nhập.
     */
    public function show(int $receiptId): AdminStockReceiptResource
    {
        $receipt = StockReceipt::query()
            ->with(['creator', 'items'])
            ->findOrFail($receiptId);

        return new AdminStockReceiptResource($receipt);
    }
}
