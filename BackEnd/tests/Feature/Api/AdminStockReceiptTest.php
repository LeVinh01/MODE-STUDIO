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
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AdminStockReceiptTest extends TestCase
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

    private function payload(ProductVariant $variant): array
    {
        return [
            'supplier_name' => 'Nhà cung cấp kiểm thử',
            'note' => 'Phiếu nhập kiểm thử',
            'items' => [
                [
                    'variant_id' => $variant->id,
                    'quantity' => 7,
                    'unit_cost' => 125000,
                ],
            ],
        ];
    }

    public function test_receipt_access_permissions(): void
    {
        $variant = ProductVariant::firstOrFail();

        // Guest không được truy cập.
        $this->getJson('/api/admin/stock/receipts')
            ->assertUnauthorized();

        $this->postJson('/api/admin/stock/receipts', [])
            ->assertUnauthorized();

        // Customer không được truy cập.
        Sanctum::actingAs($this->createUser('customer'));

        $this->getJson('/api/admin/stock/receipts')
            ->assertForbidden();

        $this->postJson(
            '/api/admin/stock/receipts',
            $this->payload($variant)
        )->assertForbidden();

        // Operator được xem nhưng không được tạo phiếu.
        Sanctum::actingAs($this->createUser('operator'));

        $this->getJson('/api/admin/stock/receipts')
            ->assertOk();

        $this->postJson(
            '/api/admin/stock/receipts',
            $this->payload($variant)
        )->assertForbidden();
    }

    public function test_admin_can_create_receipt_and_increase_stock(): void
    {
        $admin = $this->createUser('admin');

        $variant = ProductVariant::with(['product', 'color', 'size'])
            ->firstOrFail();

        $before = (int) $variant->stock_quantity;

        Sanctum::actingAs($admin);

        $response = $this->postJson(
            '/api/admin/stock/receipts',
            $this->payload($variant)
        );

        $response->assertCreated()
            ->assertJsonPath('data.supplier_name', 'Nhà cung cấp kiểm thử')
            ->assertJsonPath('data.creator.id', $admin->id)
            ->assertJsonPath('data.items.0.variant_id', $variant->id)
            ->assertJsonPath('data.items.0.product_name', $variant->product->name)
            ->assertJsonPath('data.items.0.sku', $variant->sku)
            ->assertJsonPath('data.items.0.color_name', $variant->color->name)
            ->assertJsonPath('data.items.0.size_name', $variant->size->name)
            ->assertJsonPath('data.items.0.quantity', 7)
            ->assertJsonPath('data.items.0.unit_cost', 125000)
            ->assertJsonPath('data.items.0.line_total', 875000);

        $receiptId = $response->json('data.id');
        $receiptCode = $response->json('data.receipt_code');

        // Phiếu nhập và chi tiết phiếu.
        $this->assertDatabaseHas('stock_receipts', [
            'id' => $receiptId,
            'created_by' => $admin->id,
        ]);

        $this->assertDatabaseHas('stock_receipt_items', [
            'stock_receipt_id' => $receiptId,
            'variant_id' => $variant->id,
            'quantity' => 7,
            'unit_cost' => 125000,
        ]);

        // Lịch sử điều chỉnh tồn kho.
        $this->assertDatabaseHas('stock_adjustments', [
            'variant_id' => $variant->id,
            'quantity_before' => $before,
            'delta' => 7,
            'quantity_after' => $before + 7,
            'reason' => 'Nhập kho theo phiếu ' . $receiptCode,
            'changed_by' => $admin->id,
        ]);

        // Tồn kho thực tế.
        $this->assertSame(
            $before + 7,
            (int) $variant->fresh()->stock_quantity
        );
    }

    public function test_receipt_rejects_duplicate_and_deleted_variants(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();

        Sanctum::actingAs($admin);

        // Không cho nhập trùng biến thể trong cùng phiếu.
        $duplicatePayload = $this->payload($variant);
        $duplicatePayload['items'][] = $duplicatePayload['items'][0];

        $this->postJson('/api/admin/stock/receipts', $duplicatePayload)
            ->assertUnprocessable();

        $this->assertDatabaseCount('stock_receipts', 0);

        // Không cho nhập biến thể đã xóa mềm.
        $variant->delete();

        $this->postJson(
            '/api/admin/stock/receipts',
            $this->payload($variant)
        )->assertUnprocessable()
            ->assertJsonValidationErrors(['items.0.variant_id']);

        $this->assertDatabaseCount('stock_receipts', 0);
    }

    public function test_receipt_transaction_rolls_back_on_adjustment_failure(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();

        $before = (int) $variant->stock_quantity;

        // Cố tình gây lỗi khi tạo lịch sử điều chỉnh.
        DB::unprepared("
            CREATE TRIGGER fail_stock_adjustment_insert
            BEFORE INSERT ON stock_adjustments
            BEGIN
                SELECT RAISE(ABORT, 'Forced stock adjustment failure');
            END;
        ");

        Sanctum::actingAs($admin);

        $this->postJson(
            '/api/admin/stock/receipts',
            $this->payload($variant)
        )->assertStatus(500);

        // Các dữ liệu phải được rollback hoàn toàn.
        $this->assertDatabaseCount('stock_receipts', 0);
        $this->assertDatabaseCount('stock_receipt_items', 0);
        $this->assertDatabaseCount('stock_adjustments', 0);

        $this->assertSame(
            $before,
            (int) $variant->fresh()->stock_quantity
        );
    }

    public function test_admin_can_list_and_view_receipt_but_cannot_edit_or_delete(): void
    {
        $admin = $this->createUser('admin');
        $variant = ProductVariant::firstOrFail();

        Sanctum::actingAs($admin);

        $response = $this->postJson(
            '/api/admin/stock/receipts',
            $this->payload($variant)
        );

        $response->assertCreated();

        $receiptId = $response->json('data.id');

        // Danh sách.
        $this->getJson('/api/admin/stock/receipts')
            ->assertOk()
            ->assertJsonPath('data.0.id', $receiptId);

        // Chi tiết.
        $this->getJson("/api/admin/stock/receipts/{$receiptId}")
            ->assertOk()
            ->assertJsonPath('data.id', $receiptId);

        // Không cung cấp API sửa hoặc xóa phiếu.
        $this->putJson("/api/admin/stock/receipts/{$receiptId}", [])
            ->assertStatus(405);

        $this->deleteJson("/api/admin/stock/receipts/{$receiptId}")
            ->assertStatus(405);
    }
}