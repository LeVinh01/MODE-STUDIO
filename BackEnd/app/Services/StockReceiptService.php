<?php

namespace App\Services;

use App\Models\ProductVariant;
use App\Models\StockAdjustment;
use App\Models\StockReceipt;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class StockReceiptService
{
    public const MAX_CSV_ROWS = 100;
    public const MAX_QUANTITY = 1000000;
    public const MAX_UNIT_COST = 999999999999;

    /**
     * Tạo phiếu nhập kho dùng chung cho cả nhập tay và nhập từ CSV.
     *
     * @param  array<int, array{variant_id: int, quantity: int, unit_cost: int}>  $items
     * @return array{receipt: StockReceipt, is_duplicate: bool}
     */
    public function createReceipt(
        User $creator,
        string $supplierName,
        ?string $note,
        array $items,
        ?string $idempotencyKey = null,
    ): array {
        $normalizedKey = $this->normalizeIdempotencyKey($idempotencyKey);

        if ($normalizedKey !== null) {
            $existing = StockReceipt::query()
                ->with(['creator', 'items'])
                ->where('idempotency_key', $normalizedKey)
                ->first();

            if ($existing) {
                return [
                    'receipt' => $existing,
                    'is_duplicate' => true,
                ];
            }
        }

        try {
            $receipt = DB::transaction(function () use (
                $creator,
                $supplierName,
                $note,
                $items,
                $normalizedKey,
            ) {
                $receiptCode = 'PN-'
                    . now()->format('Ymd')
                    . '-'
                    . Str::upper(Str::random(8));

                $receipt = StockReceipt::create([
                    'receipt_code' => $receiptCode,
                    'supplier_name' => trim($supplierName),
                    'note' => $note !== null && trim($note) !== '' ? trim($note) : null,
                    'created_by' => $creator->id,
                    'idempotency_key' => $normalizedKey,
                ]);

                // Khóa biến thể theo thứ tự ID để giảm nguy cơ deadlock
                // khi nhiều phiếu nhập cập nhật các biến thể cùng lúc.
                $sortedItems = collect($items)
                    ->sortBy('variant_id')
                    ->values();

                foreach ($sortedItems as $item) {
                    $variant = ProductVariant::query()
                        ->whereNull('deleted_at')
                        ->with(['product', 'color', 'size'])
                        ->lockForUpdate()
                        ->findOrFail((int) $item['variant_id']);

                    $before = (int) $variant->stock_quantity;
                    $quantity = (int) $item['quantity'];
                    $after = $before + $quantity;

                    // Lưu thông tin tồn kho mới.
                    $variant->update([
                        'stock_quantity' => $after,
                    ]);

                    // Lưu chi tiết phiếu nhập với dữ liệu snapshot.
                    $receipt->items()->create([
                        'variant_id' => $variant->id,
                        'product_name' => $variant->product->name,
                        'sku' => $variant->sku,
                        'color_name' => $variant->color?->name ?? 'Không áp dụng',
                        'size_name' => $variant->size?->name ?? 'Không áp dụng',
                        'quantity' => $quantity,
                        'unit_cost' => (int) $item['unit_cost'],
                    ]);

                    // Ghi nhận biến động tồn kho vào lịch sử hiện có.
                    StockAdjustment::create([
                        'variant_id' => $variant->id,
                        'quantity_before' => $before,
                        'delta' => $quantity,
                        'quantity_after' => $after,
                        'reason' => 'Nhập kho theo phiếu ' . $receiptCode,
                        'changed_by' => $creator->id,
                    ]);
                }

                return $receipt->load(['creator', 'items']);
            }, 3);

            return [
                'receipt' => $receipt,
                'is_duplicate' => false,
            ];
        } catch (UniqueConstraintViolationException $e) {
            if ($normalizedKey !== null) {
                $existing = StockReceipt::query()
                    ->with(['creator', 'items'])
                    ->where('idempotency_key', $normalizedKey)
                    ->first();

                if ($existing) {
                    return [
                        'receipt' => $existing,
                        'is_duplicate' => true,
                    ];
                }
            }

            throw $e;
        }
    }

    /**
     * Đọc và kiểm tra toàn bộ file CSV nhập kho (hỗ trợ UTF-8 BOM và cả "," lẫn ";").
     *
     * @return array{
     *   valid_items: array<int, array<string, mixed>>,
     *   errors: array<int, array{row: int, sku: string|null, field: string, message: string}>,
     *   summary: array{total_rows: int, valid_rows: int, error_rows: int, total_quantity: int, total_amount: int}
     * }
     */
    public function parseAndValidateCsv(UploadedFile $file): array
    {
        $realPath = $file->getRealPath();
        $content = $realPath ? @file_get_contents($realPath) : false;

        if ($content === false || trim($content) === '') {
            return $this->buildCsvResult([], [[
                'row' => 1,
                'sku' => null,
                'field' => 'file',
                'message' => 'File CSV rỗng hoặc không thể đọc được.',
            ]]);
        }

        // Loại bỏ UTF-8 BOM nếu xuất từ Excel
        if (str_starts_with($content, "\xEF\xBB\xBF")) {
            $content = substr($content, 3);
        }

        // Chuẩn hóa xuống dòng về \n
        $content = str_replace(["\r\n", "\r"], "\n", $content);

        $stream = fopen('php://temp', 'r+');
        if ($stream === false) {
            return $this->buildCsvResult([], [[
                'row' => 1,
                'sku' => null,
                'field' => 'file',
                'message' => 'Không thể xử lý nội dung file CSV.',
            ]]);
        }

        fwrite($stream, $content);
        rewind($stream);

        // Đọc dòng header đầu tiên không rỗng để nhận diện dấu phân cách "," hoặc ";"
        $headerLine = null;
        $headerRowNumber = 0;
        while (($rawLine = fgets($stream)) !== false) {
            $headerRowNumber++;
            if (trim($rawLine) !== '') {
                $headerLine = $rawLine;
                break;
            }
        }

        if ($headerLine === null) {
            fclose($stream);
            return $this->buildCsvResult([], [[
                'row' => 1,
                'sku' => null,
                'field' => 'file',
                'message' => 'File CSV không có dòng tiêu đề.',
            ]]);
        }

        $delimiter = $this->detectDelimiter($headerLine);
        $rawHeaders = str_getcsv($headerLine, $delimiter);
        $normalizedHeaders = array_map(
            static fn ($h) => strtolower(trim((string) $h)),
            $rawHeaders,
        );

        $requiredColumns = ['sku', 'quantity', 'unit_cost'];
        $columnIndexes = [];
        $missingColumns = [];

        foreach ($requiredColumns as $col) {
            $idx = array_search($col, $normalizedHeaders, true);
            if ($idx === false) {
                $missingColumns[] = $col;
            } else {
                $columnIndexes[$col] = $idx;
            }
        }

        if (!empty($missingColumns)) {
            fclose($stream);
            return $this->buildCsvResult([], [[
                'row' => $headerRowNumber,
                'sku' => null,
                'field' => 'header',
                'message' => 'Thiếu cột bắt buộc trong file CSV: ' . implode(', ', $missingColumns) . '. Header chuẩn: sku,quantity,unit_cost.',
            ]]);
        }

        $dataRows = [];
        $errors = [];
        $rowNumber = $headerRowNumber;

        while (($cols = fgetcsv($stream, 0, $delimiter)) !== false) {
            $rowNumber++;

            // Bỏ qua dòng trống hoàn toàn
            $isEmptyRow = count(array_filter(
                $cols,
                static fn ($val) => trim((string) $val) !== '',
            )) === 0;

            if ($isEmptyRow) {
                continue;
            }

            if (count($dataRows) >= self::MAX_CSV_ROWS) {
                $errors[] = [
                    'row' => $rowNumber,
                    'sku' => null,
                    'field' => 'file',
                    'message' => 'Một phiếu nhập CSV tối đa ' . self::MAX_CSV_ROWS . ' dòng dữ liệu.',
                ];
                break;
            }

            $dataRows[] = [
                'row' => $rowNumber,
                'cols' => $cols,
            ];
        }

        fclose($stream);

        if (empty($dataRows) && empty($errors)) {
            return $this->buildCsvResult([], [[
                'row' => $headerRowNumber + 1,
                'sku' => null,
                'field' => 'file',
                'message' => 'File CSV không có dòng dữ liệu nào.',
            ]]);
        }

        // Thu thập SKU để truy vấn một lần (tránh N+1 query)
        $allSkus = [];
        foreach ($dataRows as $entry) {
            $skuVal = trim((string) ($entry['cols'][$columnIndexes['sku']] ?? ''));
            if ($skuVal !== '') {
                $allSkus[] = $skuVal;
            }
        }

        $variantsBySku = ProductVariant::query()
            ->withTrashed()
            ->with(['product', 'color', 'size'])
            ->whereIn('sku', array_unique($allSkus))
            ->get()
            ->keyBy(static fn (ProductVariant $v) => strtolower(trim($v->sku)));

        $skuFirstSeenRow = [];
        $validItems = [];

        foreach ($dataRows as $entry) {
            $row = $entry['row'];
            $cols = $entry['cols'];
            $rowHasError = false;

            $skuRaw = trim((string) ($cols[$columnIndexes['sku']] ?? ''));
            $quantityRaw = trim((string) ($cols[$columnIndexes['quantity']] ?? ''));
            $unitCostRaw = trim((string) ($cols[$columnIndexes['unit_cost']] ?? ''));

            if (
                !array_key_exists($columnIndexes['sku'], $cols)
                || !array_key_exists($columnIndexes['quantity'], $cols)
                || !array_key_exists($columnIndexes['unit_cost'], $cols)
            ) {
                $errors[] = [
                    'row' => $row,
                    'sku' => $skuRaw !== '' ? $skuRaw : null,
                    'field' => 'row',
                    'message' => 'Dòng thiếu cột dữ liệu (cần đủ sku, quantity, unit_cost).',
                ];
                continue;
            }

            // Kiểm tra SKU
            $variant = null;
            if ($skuRaw === '') {
                $errors[] = [
                    'row' => $row,
                    'sku' => null,
                    'field' => 'sku',
                    'message' => 'SKU không được để trống.',
                ];
                $rowHasError = true;
            } else {
                $skuKey = strtolower($skuRaw);

                if (isset($skuFirstSeenRow[$skuKey])) {
                    $errors[] = [
                        'row' => $row,
                        'sku' => $skuRaw,
                        'field' => 'sku',
                        'message' => "SKU bị trùng với dòng {$skuFirstSeenRow[$skuKey]}.",
                    ];
                    $rowHasError = true;
                } else {
                    $skuFirstSeenRow[$skuKey] = $row;
                }

                $variant = $variantsBySku->get($skuKey);
                if (!$variant) {
                    $errors[] = [
                        'row' => $row,
                        'sku' => $skuRaw,
                        'field' => 'sku',
                        'message' => 'SKU không tồn tại trong hệ thống.',
                    ];
                    $rowHasError = true;
                } elseif ($variant->trashed()) {
                    $errors[] = [
                        'row' => $row,
                        'sku' => $skuRaw,
                        'field' => 'sku',
                        'message' => 'Biến thể của SKU này đã bị xóa mềm.',
                    ];
                    $rowHasError = true;
                }
            }

            // Kiểm tra quantity (số nguyên dương 1..1.000.000)
            $quantity = null;
            if ($quantityRaw === '') {
                $errors[] = [
                    'row' => $row,
                    'sku' => $skuRaw !== '' ? $skuRaw : null,
                    'field' => 'quantity',
                    'message' => 'Số lượng không được để trống.',
                ];
                $rowHasError = true;
            } elseif (!preg_match('/^\d+$/', $quantityRaw)) {
                $errors[] = [
                    'row' => $row,
                    'sku' => $skuRaw !== '' ? $skuRaw : null,
                    'field' => 'quantity',
                    'message' => 'Số lượng phải là số nguyên dương.',
                ];
                $rowHasError = true;
            } else {
                $quantity = (int) $quantityRaw;
                if ($quantity < 1) {
                    $errors[] = [
                        'row' => $row,
                        'sku' => $skuRaw !== '' ? $skuRaw : null,
                        'field' => 'quantity',
                        'message' => 'Số lượng nhập tối thiểu là 1.',
                    ];
                    $rowHasError = true;
                } elseif ($quantity > self::MAX_QUANTITY) {
                    $errors[] = [
                        'row' => $row,
                        'sku' => $skuRaw !== '' ? $skuRaw : null,
                        'field' => 'quantity',
                        'message' => 'Số lượng nhập vượt quá giới hạn cho phép (tối đa 1.000.000).',
                    ];
                    $rowHasError = true;
                }
            }

            // Kiểm tra unit_cost (số nguyên không âm 0..999.999.999.999)
            $unitCost = null;
            if ($unitCostRaw === '') {
                $errors[] = [
                    'row' => $row,
                    'sku' => $skuRaw !== '' ? $skuRaw : null,
                    'field' => 'unit_cost',
                    'message' => 'Giá nhập không được để trống.',
                ];
                $rowHasError = true;
            } elseif (!preg_match('/^\d+$/', $unitCostRaw)) {
                $errors[] = [
                    'row' => $row,
                    'sku' => $skuRaw !== '' ? $skuRaw : null,
                    'field' => 'unit_cost',
                    'message' => 'Giá nhập phải là số nguyên không âm.',
                ];
                $rowHasError = true;
            } else {
                $unitCost = (int) $unitCostRaw;
                if ($unitCost > self::MAX_UNIT_COST) {
                    $errors[] = [
                        'row' => $row,
                        'sku' => $skuRaw !== '' ? $skuRaw : null,
                        'field' => 'unit_cost',
                        'message' => 'Giá nhập vượt quá giới hạn cho phép.',
                    ];
                    $rowHasError = true;
                }
            }

            if (!$rowHasError && $variant !== null && $quantity !== null && $unitCost !== null) {
                $validItems[] = [
                    'row' => $row,
                    'variant_id' => $variant->id,
                    'product_name' => $variant->product?->name ?? 'Không xác định',
                    'sku' => $variant->sku,
                    'color_name' => $variant->color?->name ?? 'Không áp dụng',
                    'size_name' => $variant->size?->name ?? 'Không áp dụng',
                    'stock_quantity' => (int) $variant->stock_quantity,
                    'quantity' => $quantity,
                    'unit_cost' => $unitCost,
                    'line_total' => $quantity * $unitCost,
                ];
            }
        }

        return $this->buildCsvResult($validItems, $errors, count($dataRows));
    }

    /**
     * Tự động nhận diện dấu phân cách "," hoặc ";" từ dòng tiêu đề CSV.
     */
    private function detectDelimiter(string $headerLine): string
    {
        $commaCount = substr_count($headerLine, ',');
        $semicolonCount = substr_count($headerLine, ';');

        return $semicolonCount > $commaCount ? ';' : ',';
    }

    private function normalizeIdempotencyKey(?string $key): ?string
    {
        if ($key === null) {
            return null;
        }

        $trimmed = trim($key);
        if ($trimmed === '') {
            return null;
        }

        return substr($trimmed, 0, 64);
    }

    /**
     * @param  array<int, array<string, mixed>>  $validItems
     * @param  array<int, array{row: int, sku: string|null, field: string, message: string}>  $errors
     * @return array{
     *   valid_items: array<int, array<string, mixed>>,
     *   errors: array<int, array{row: int, sku: string|null, field: string, message: string}>,
     *   summary: array{total_rows: int, valid_rows: int, error_rows: int, total_quantity: int, total_amount: int}
     * }
     */
    private function buildCsvResult(array $validItems, array $errors, int $totalRows = 0): array
    {
        $totalQuantity = 0;
        $totalAmount = 0;

        foreach ($validItems as $item) {
            $totalQuantity += (int) $item['quantity'];
            $totalAmount += (int) $item['line_total'];
        }

        $errorRowSet = [];
        foreach ($errors as $err) {
            $errorRowSet[$err['row']] = true;
        }

        return [
            'valid_items' => $validItems,
            'errors' => $errors,
            'summary' => [
                'total_rows' => $totalRows,
                'valid_rows' => count($validItems),
                'error_rows' => count($errorRowSet),
                'total_quantity' => $totalQuantity,
                'total_amount' => $totalAmount,
            ],
        ];
    }
}
