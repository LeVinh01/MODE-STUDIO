<?php

namespace Tests\Feature\Api;

use App\Enums\UserStatus;
use App\Models\ProductVariant;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\BrandSeeder;
use Database\Seeders\CategorySeeder;
use Database\Seeders\ColorSeeder;
use Database\Seeders\ProductSeeder;
use Database\Seeders\RoleSeeder;
use Database\Seeders\SizeSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AdminStockReceiptCsvTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed([
            RoleSeeder::class,
            ColorSeeder::class,
            SizeSeeder::class,
            CategorySeeder::class,
            BrandSeeder::class,
            ProductSeeder::class,
        ]);
    }

    private function createUser(string $roleName): User
    {
        $role = Role::where('name', $roleName)->firstOrFail();

        return User::create([
            'full_name' => ucfirst($roleName) . ' User',
            'email' => $roleName . '_' . uniqid() . '@example.com',
            'phone' => '090' . rand(1000000, 9999999),
            'password' => Hash::make('Secret123!'),
            'role_id' => $role->id,
            'status' => UserStatus::Active,
        ]);
    }

    private function makeCsvFile(string $content, string $filename = 'import.csv'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($filename, $content);
    }

    public function test_csv_endpoints_require_admin_role(): void
    {
        $file = $this->makeCsvFile("sku,quantity,unit_cost\nABC,1,10000\n");

        $this->postJson('/api/admin/stock/receipts/csv/preview', ['file' => $file])
            ->assertUnauthorized();

        Sanctum::actingAs($this->createUser('operator'));

        $this->postJson('/api/admin/stock/receipts/csv/preview', ['file' => $file])
            ->assertForbidden();

        $this->postJson('/api/admin/stock/receipts/csv/import', [
            'file' => $file,
            'supplier_name' => 'NCC Test',
        ])->assertForbidden();
    }

    public function test_preview_supports_utf8_bom_and_semicolon_delimiter(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::with(['product', 'color', 'size'])->firstOrFail();
        Sanctum::actingAs($admin);

        $csv = "\xEF\xBB\xBFsku;quantity;unit_cost\n{$variant->sku};5;120000\n";
        $response = $this->postJson('/api/admin/stock/receipts/csv/preview', [
            'file' => $this->makeCsvFile($csv),
        ]);

        $response->assertOk()
            ->assertJsonPath('data.summary.total_rows', 1)
            ->assertJsonPath('data.summary.valid_rows', 1)
            ->assertJsonPath('data.summary.error_rows', 0)
            ->assertJsonPath('data.summary.total_quantity', 5)
            ->assertJsonPath('data.summary.total_amount', 600000)
            ->assertJsonPath('data.valid_items.0.variant_id', $variant->id)
            ->assertJsonPath('data.valid_items.0.sku', $variant->sku);

        // Preview không được ghi vào DB
        $this->assertDatabaseCount('stock_receipts', 0);
    }

    public function test_preview_reports_header_and_row_errors_clearly(): void
    {
        $admin = $this->createUser('admin');
        $variants = ProductVariant::take(2)->get();
        $activeVariant = $variants[0];
        $deletedVariant = $variants[1];
        $deletedVariant->delete();

        Sanctum::actingAs($admin);

        // Thiếu cột bắt buộc
        $this->postJson('/api/admin/stock/receipts/csv/preview', [
            'file' => $this->makeCsvFile("sku,qty\n{$activeVariant->sku},2\n"),
        ])->assertOk()
            ->assertJsonPath('data.errors.0.field', 'header');

        // Nhiều lỗi dòng: trùng SKU, không tồn tại, đã xóa mềm, quantity sai, unit_cost trống
        $badCsv = implode("\n", [
            'sku,quantity,unit_cost',
            "{$activeVariant->sku},2,100000",
            "{$activeVariant->sku},0,",
            'SKU-KHONG-TON-TAI,3,50000',
            "{$deletedVariant->sku},1,50000",
        ]);

        $res = $this->postJson('/api/admin/stock/receipts/csv/preview', [
            'file' => $this->makeCsvFile($badCsv),
        ])->assertOk();

        $this->assertSame(1, $res->json('data.summary.valid_rows'));
        $this->assertGreaterThanOrEqual(4, count($res->json('data.errors')));
    }

    public function test_import_rejects_entire_file_when_any_row_is_invalid(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();
        $before = (int) $variant->stock_quantity;

        Sanctum::actingAs($admin);

        $csv = "sku,quantity,unit_cost\n{$variant->sku},10,100000\nBAD-SKU,5,50000\n";

        $this->postJson('/api/admin/stock/receipts/csv/import', [
            'file' => $this->makeCsvFile($csv),
            'supplier_name' => 'NCC Atomic',
        ])->assertUnprocessable()
            ->assertJsonPath('errors.0.sku', 'BAD-SKU');

        $this->assertDatabaseCount('stock_receipts', 0);
        $this->assertDatabaseCount('stock_receipt_items', 0);
        $this->assertDatabaseCount('stock_adjustments', 0);
        $this->assertSame($before, (int) $variant->fresh()->stock_quantity);
    }

    public function test_import_creates_receipt_increments_stock_and_handles_idempotency_key(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();
        $before = (int) $variant->stock_quantity;

        Sanctum::actingAs($admin);

        $csv = "sku,quantity,unit_cost\n{$variant->sku},6,150000\n";
        $key = 'csv-test-key-123456';

        $first = $this->postJson('/api/admin/stock/receipts/csv/import', [
            'file' => $this->makeCsvFile($csv),
            'supplier_name' => 'NCC Thành Công',
            'note' => 'Nhập CSV',
            'idempotency_key' => $key,
        ]);

        $first->assertCreated()
            ->assertJsonPath('data.supplier_name', 'NCC Thành Công')
            ->assertJsonPath('data.items.0.quantity', 6)
            ->assertJsonPath('data.items.0.unit_cost', 150000);

        $receiptId = $first->json('data.id');

        // Gửi lại đúng idempotency_key -> trả lại phiếu cũ (200), không cộng tồn lần 2
        $second = $this->postJson('/api/admin/stock/receipts/csv/import', [
            'file' => $this->makeCsvFile($csv),
            'supplier_name' => 'NCC Thành Công',
            'note' => 'Nhập CSV',
            'idempotency_key' => $key,
        ]);

        $second->assertOk()
            ->assertJsonPath('data.id', $receiptId);

        $this->assertDatabaseCount('stock_receipts', 1);
        $this->assertDatabaseCount('stock_adjustments', 1);
        $this->assertSame($before + 6, (int) $variant->fresh()->stock_quantity);
    }

    public function test_manual_store_also_supports_idempotency_key(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();
        $before = (int) $variant->stock_quantity;

        Sanctum::actingAs($admin);

        $payload = [
            'supplier_name' => 'NCC Manual',
            'idempotency_key' => 'manual-key-999999',
            'items' => [
                [
                    'variant_id' => $variant->id,
                    'quantity' => 4,
                    'unit_cost' => 90000,
                ],
            ],
        ];

        $first = $this->postJson('/api/admin/stock/receipts', $payload)->assertCreated();
        $second = $this->postJson('/api/admin/stock/receipts', $payload)->assertOk();

        $this->assertSame($first->json('data.id'), $second->json('data.id'));
        $this->assertDatabaseCount('stock_receipts', 1);
        $this->assertSame($before + 4, (int) $variant->fresh()->stock_quantity);
    }

    public function test_preview_rejects_csv_with_more_than_100_rows(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();
        Sanctum::actingAs($admin);

        $lines = ['sku,quantity,unit_cost'];
        for ($i = 1; $i <= 101; $i++) {
            $lines[] = "{$variant->sku},1,10000";
        }

        $res = $this->postJson('/api/admin/stock/receipts/csv/preview', [
            'file' => $this->makeCsvFile(implode("\n", $lines)),
        ])->assertOk();

        $messages = collect($res->json('data.errors'))->pluck('message')->implode(' ');
        $this->assertStringContainsString('tối đa 100 dòng', $messages);
    }
}
