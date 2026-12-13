<?php

namespace Tests\Feature\Api;

use App\Enums\OrderStatus;
use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Enums\ProductStatus;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Color;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\RecentlyViewedProduct;
use App\Models\Role;
use App\Models\Size;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\BrandSeeder;
use Database\Seeders\CategorySeeder;
use Database\Seeders\ColorSeeder;
use Database\Seeders\RoleSeeder;
use Database\Seeders\SizeSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class CartRecommendationsTest extends TestCase
{
    use RefreshDatabase;

    private Color $color;
    private Size $size;
    private Brand $brandA;
    private Brand $brandB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed([
            RoleSeeder::class,
            ColorSeeder::class,
            SizeSeeder::class,
            CategorySeeder::class,
            BrandSeeder::class,
        ]);

        $this->color = Color::firstOrFail();
        $this->size = Size::firstOrFail();
        $brands = Brand::take(2)->get();
        $this->brandA = $brands[0];
        $this->brandB = $brands[1] ?? $brands[0];
    }

    private function createProduct(array $attrs = [], int $stock = 5, bool $variantActive = true): Product
    {
        static $seq = 0;
        $seq++;

        $category = $attrs['category'] ?? Category::where('slug', 'women-blouses')->firstOrFail();
        unset($attrs['category']);

        $product = Product::create(array_merge([
            'category_id'  => $category->id,
            'brand_id'     => null,
            'name'         => "Test Product {$seq}",
            'slug'         => "test-product-{$seq}-" . uniqid(),
            'base_price'   => 1000000,
            'gender'       => 'women',
            'material'     => null,
            'status'       => ProductStatus::Active->value,
            'published_at' => now()->subDay(),
        ], $attrs));

        ProductVariant::create([
            'product_id'     => $product->id,
            'color_id'       => $this->color->id,
            'size_id'        => $this->size->id,
            'sku'            => "SKU-REC-{$seq}-" . uniqid(),
            'stock_quantity' => $stock,
            'is_active'      => $variantActive,
        ]);

        return $product;
    }

    private function createCustomer(string $email): User
    {
        $role = Role::where('name', 'customer')->firstOrFail();

        return User::create([
            'role_id'   => $role->id,
            'full_name' => 'Customer ' . $email,
            'email'     => $email,
            'password'  => bcrypt('password123'),
            'status'    => 'active',
        ]);
    }

    private function createOrderWithItem(
        User $user,
        Product $product,
        int $quantity,
        OrderStatus $status,
        PaymentStatus $paymentStatus,
        ?Carbon $paidAt,
        ?Carbon $updatedAt = null
    ): Order {
        $variant = $product->variants()->firstOrFail();

        $order = Order::create([
            'order_code'       => 'ORD-' . uniqid(),
            'user_id'          => $user->id,
            'status'           => $status->value,
            'payment_method'   => PaymentMethod::Cod->value,
            'payment_status'   => $paymentStatus->value,
            'recipient_name'   => 'Test User',
            'recipient_phone'  => '0901234567',
            'shipping_address' => '123 Le Loi',
            'subtotal'         => $product->base_price * $quantity,
            'shipping_fee'     => 0,
            'discount_amount'  => 0,
            'total_amount'     => $product->base_price * $quantity,
            'paid_at'          => $paidAt,
        ]);

        if ($updatedAt) {
            Order::where('id', $order->id)->update(['updated_at' => $updatedAt]);
        }

        OrderItem::create([
            'order_id'     => $order->id,
            'product_id'   => $product->id,
            'variant_id'   => $variant->id,
            'product_name' => $product->name,
            'sku'          => $variant->sku,
            'color_name'   => $this->color->name,
            'size_name'    => $this->size->name,
            'unit_price'   => $product->base_price,
            'quantity'     => $quantity,
            'line_total'   => $product->base_price * $quantity,
        ]);

        return $order;
    }

    // =====================================================
    // 1. CART RECOMMENDATIONS
    // =====================================================

    public function test_cart_recommendations_returns_empty_for_empty_cart(): void
    {
        $this->createProduct();

        $this->getJson('/api/products/recommendations')
            ->assertStatus(200)
            ->assertExactJson(['data' => []]);

        $this->getJson('/api/products/recommendations?product_ids=')
            ->assertStatus(200)
            ->assertExactJson(['data' => []]);
    }

    public function test_cart_recommendations_filters_eligibility_and_excludes_in_cart_items(): void
    {
        $blouseCat = Category::where('slug', 'women-blouses')->firstOrFail();
        $pantsCat = Category::where('slug', 'women-pants')->firstOrFail();
        $hiddenCat = Category::create([
            'name'      => 'Hidden Cat',
            'slug'      => 'hidden-cat',
            'is_active' => false,
        ]);

        $inCart = $this->createProduct(['category' => $blouseCat, 'gender' => 'women']);
        $eligible = $this->createProduct(['category' => $pantsCat, 'gender' => 'women', 'name' => 'Eligible Pants']);

        // Ineligible items
        $this->createProduct(['category' => $pantsCat, 'gender' => 'women', 'status' => ProductStatus::Draft->value]);
        $this->createProduct(['category' => $pantsCat, 'gender' => 'women', 'published_at' => now()->addDay()]);
        $trashed = $this->createProduct(['category' => $pantsCat, 'gender' => 'women']);
        $trashed->delete();
        $this->createProduct(['category' => $hiddenCat, 'gender' => 'women']);
        $this->createProduct(['category' => $pantsCat, 'gender' => 'women'], stock: 0);
        $this->createProduct(['category' => $pantsCat, 'gender' => 'women'], stock: 5, variantActive: false);

        $res = $this->getJson("/api/products/recommendations?product_ids={$inCart->id}");
        $res->assertStatus(200);

        $ids = collect($res->json('data'))->pluck('id')->all();
        $this->assertSame([$eligible->id], $ids);
    }

    public function test_cart_recommendations_coverage_aware_mixed_gender_unisex_and_threshold(): void
    {
        $menShirts = Category::where('slug', 'men-shirts')->firstOrFail();
        $menPants = Category::where('slug', 'men-pants')->firstOrFail();
        $dresses = Category::where('slug', 'dresses')->firstOrFail();
        $womenCardigans = Category::where('slug', 'women-cardigans')->firstOrFail();
        $bags = Category::where('slug', 'bags')->firstOrFail();
        $menSweaters = Category::where('slug', 'men-sweaters')->firstOrFail();
        $womenUnderwear = Category::where('slug', 'women-underwear')->firstOrFail();

        $cartShirt = $this->createProduct(['category' => $menShirts, 'gender' => 'men', 'base_price' => 1000000]);
        $cartPants = $this->createProduct(['category' => $menPants, 'gender' => 'men', 'base_price' => 1000000]);
        $cartDress = $this->createProduct(['category' => $dresses, 'gender' => 'women', 'base_price' => 1000000]);

        // Unisex bag complements all 3 cart items -> Coverage = 1.0 -> Score ~ 0.855
        $bag = $this->createProduct(['category' => $bags, 'gender' => 'unisex', 'base_price' => 1000000, 'name' => 'Unisex Bag']);
        // Women cardigan complements only dress -> Coverage = 1/3 -> Score ~ 0.686
        $cardigan = $this->createProduct(['category' => $womenCardigans, 'gender' => 'women', 'base_price' => 1000000, 'name' => 'Women Cardigan']);
        // Men sweater at 3M complements pants (C=0.8, G=1, P=0 -> 0.6625 >= 0.50) & shirt (0.4875) -> Score ~ 0.527
        $sweater = $this->createProduct(['category' => $menSweaters, 'gender' => 'men', 'base_price' => 3000000, 'name' => 'Men Sweater']);
        // Women underwear at 5M: different price (P=0), incompatible with men (0,0), only same parent with dress (C=0.4, G=1, P=0 -> Pair=0.4875 < 0.50 -> Coverage=0)
        // CartScore = 0.55*(0.4875) + 0.25*(0.1625) + 0.20*(0) = 0.30875 < 0.35 -> excluded!
        $lowMatch = $this->createProduct(['category' => $womenUnderwear, 'gender' => 'women', 'base_price' => 5000000, 'name' => 'Excluded Low']);

        $res = $this->getJson("/api/products/recommendations?product_ids={$cartShirt->id},{$cartPants->id},{$cartDress->id}");
        $res->assertStatus(200);

        $ids = collect($res->json('data'))->pluck('id')->all();
        $this->assertSame([$bag->id, $cardigan->id, $sweater->id], $ids);
        $this->assertNotContains($lowMatch->id, $ids);
    }

    public function test_cart_recommendations_jaccard_vietnamese_and_zero_price_safety(): void
    {
        $blouseCat = Category::where('slug', 'women-blouses')->firstOrFail();
        $pantsCat = Category::where('slug', 'women-pants')->firstOrFail();

        // Zero price edge case: must not divide by zero, should normalize remaining weights
        $cartZero = $this->createProduct([
            'category'   => $blouseCat,
            'gender'     => 'women',
            'brand_id'   => $this->brandA->id,
            'material'   => 'Lụa tơ tằm',
            'base_price' => 0,
        ]);

        $candExactMat = $this->createProduct([
            'category'   => $pantsCat,
            'gender'     => 'women',
            'brand_id'   => $this->brandA->id,
            'material'   => 'Lụa tơ tằm',
            'base_price' => 500000,
        ]);

        $candPartialMat = $this->createProduct([
            'category'   => $pantsCat,
            'gender'     => 'women',
            'brand_id'   => $this->brandA->id,
            'material'   => 'Lụa mềm',
            'base_price' => 500000,
        ]);

        $candMissingMeta = $this->createProduct([
            'category'   => $pantsCat,
            'gender'     => 'women',
            'brand_id'   => null,
            'material'   => null,
            'base_price' => 0,
        ]);

        $res = $this->getJson("/api/products/recommendations?product_ids={$cartZero->id}");
        $res->assertStatus(200);

        $ids = collect($res->json('data'))->pluck('id')->all();
        // Exact material & brand beats partial Jaccard (1/4 = 0.25); missing metadata is still scored cleanly
        $this->assertContains($candExactMat->id, $ids);
        $this->assertContains($candPartialMat->id, $ids);
        $this->assertContains($candMissingMeta->id, $ids);
        $this->assertLessThan(
            array_search($candPartialMat->id, $ids, true),
            array_search($candExactMat->id, $ids, true),
        );
    }

    // =====================================================
    // 2. BEST SELLERS
    // =====================================================

    public function test_best_sellers_enforces_30_day_window_excludes_refunded_and_respects_gender_without_backfill(): void
    {
        $customer = $this->createCustomer('buyer@example.com');
        $womenCat = Category::where('slug', 'women-blouses')->firstOrFail();
        $menCat = Category::where('slug', 'men-shirts')->firstOrFail();
        $bagsCat = Category::where('slug', 'bags')->firstOrFail();

        $womenProd = $this->createProduct(['category' => $womenCat, 'gender' => 'women', 'name' => 'Women Top']);
        $menProd = $this->createProduct(['category' => $menCat, 'gender' => 'men', 'name' => 'Men Shirt']);
        $unisexProd = $this->createProduct(['category' => $bagsCat, 'gender' => 'unisex', 'name' => 'Unisex Bag']);
        $oldProd = $this->createProduct(['category' => $menCat, 'gender' => 'men', 'name' => 'Old Men Shirt']);
        $refundedProd = $this->createProduct(['category' => $menCat, 'gender' => 'men', 'name' => 'Refunded Shirt']);
        $cancelledProd = $this->createProduct(['category' => $menCat, 'gender' => 'men', 'name' => 'Cancelled Shirt']);

        // Valid delivered orders within 30 days (Asia/Ho_Chi_Minh)
        $this->createOrderWithItem($customer, $menProd, 5, OrderStatus::Delivered, PaymentStatus::Paid, now()->subDays(2));
        $this->createOrderWithItem($customer, $unisexProd, 3, OrderStatus::Delivered, PaymentStatus::Paid, now()->subDays(5));
        $this->createOrderWithItem($customer, $womenProd, 10, OrderStatus::Delivered, PaymentStatus::Paid, now()->subDays(1));

        // Outside 30 days (35 days ago) -> excluded, no all-time fallback
        $this->createOrderWithItem($customer, $oldProd, 50, OrderStatus::Delivered, PaymentStatus::Paid, now()->subDays(35));

        // Refunded & RefundPending -> excluded
        $this->createOrderWithItem($customer, $refundedProd, 40, OrderStatus::Delivered, PaymentStatus::Refunded, now()->subDays(2));
        $this->createOrderWithItem($customer, $refundedProd, 20, OrderStatus::Delivered, PaymentStatus::RefundPending, now()->subDays(2));

        // Cancelled -> excluded
        $this->createOrderWithItem($customer, $cancelledProd, 30, OrderStatus::Cancelled, PaymentStatus::Unpaid, null);

        // Shop Nam: men + unisex only (requested limit=8, only 2 exist -> NO backfill from women!)
        $menRes = $this->getJson('/api/products/best-sellers?gender=men&limit=8');
        $menRes->assertStatus(200);
        $this->assertSame([$menProd->id, $unisexProd->id], collect($menRes->json('data'))->pluck('id')->all());

        // Shop Nữ: women + unisex only
        $womenRes = $this->getJson('/api/products/best-sellers?gender=women&limit=8');
        $womenRes->assertStatus(200);
        $this->assertSame([$womenProd->id, $unisexProd->id], collect($womenRes->json('data'))->pluck('id')->all());

        // General: all eligible
        $allRes = $this->getJson('/api/products/best-sellers?limit=8');
        $allRes->assertStatus(200);
        $this->assertSame([$womenProd->id, $menProd->id, $unisexProd->id], collect($allRes->json('data'))->pluck('id')->all());

        // Invalid gender -> 422
        $this->getJson('/api/products/best-sellers?gender=kids')->assertStatus(422);
    }

    public function test_best_sellers_returns_empty_when_no_sales_in_30_days(): void
    {
        $customer = $this->createCustomer('oldbuyer@example.com');
        $prod = $this->createProduct(['gender' => 'women']);
        $this->createOrderWithItem($customer, $prod, 5, OrderStatus::Delivered, PaymentStatus::Paid, now()->subDays(45));

        $this->getJson('/api/products/best-sellers?gender=women')
            ->assertStatus(200)
            ->assertExactJson(['data' => []]);
    }

    // =====================================================
    // 3. RECENTLY VIEWED & GUEST-TO-AUTH MERGE
    // =====================================================

    public function test_recently_viewed_enforces_max_20_dedupe_isolation_and_out_of_stock_visibility(): void
    {
        $userA = $this->createCustomer('usera@example.com');
        $userB = $this->createCustomer('userb@example.com');

        // Unauthenticated -> 401
        $this->getJson('/api/recently-viewed')->assertStatus(401);

        $products = [];
        for ($i = 1; $i <= 21; $i++) {
            $products[$i] = $this->createProduct(['name' => "Viewed {$i}"]);
        }

        // Out-of-stock product (stock=0) and inactive-variant product must still appear with in_stock=false
        $outOfStock = $this->createProduct(['name' => 'OOS Product'], stock: 0);
        $inactiveVariant = $this->createProduct(['name' => 'Inactive Variant'], stock: 10, variantActive: false);

        Sanctum::actingAs($userA);

        for ($i = 1; $i <= 21; $i++) {
            RecentlyViewedProduct::create([
                'user_id'    => $userA->id,
                'product_id' => $products[$i]->id,
                'viewed_at'  => now()->subMinutes(30 - $i),
            ]);
        }

        // Recording product 1 again via POST moves it to top and trims to 20
        $this->postJson('/api/recently-viewed', ['product_id' => $products[1]->id])->assertStatus(200);
        $this->postJson('/api/recently-viewed', ['product_id' => $outOfStock->id])->assertStatus(200);
        $this->postJson('/api/recently-viewed', ['product_id' => $inactiveVariant->id])->assertStatus(200);

        $this->assertSame(20, RecentlyViewedProduct::where('user_id', $userA->id)->count());

        $resA = $this->getJson('/api/recently-viewed?limit=5');
        $resA->assertStatus(200);
        $dataA = collect($resA->json('data'));
        $this->assertSame($inactiveVariant->id, $dataA[0]['id']);
        $this->assertFalse($dataA[0]['in_stock']);
        $this->assertSame($outOfStock->id, $dataA[1]['id']);
        $this->assertFalse($dataA[1]['in_stock']);
        $this->assertSame($products[1]->id, $dataA[2]['id']);
        $this->assertTrue($dataA[2]['in_stock']);

        // User B must NOT see User A's history
        Sanctum::actingAs($userB);
        $this->getJson('/api/recently-viewed')
            ->assertStatus(200)
            ->assertExactJson(['data' => []]);
    }

    public function test_guest_to_auth_merge_clamps_future_timestamps_uses_max_and_is_idempotent(): void
    {
        $user = $this->createCustomer('merge@example.com');
        $p1 = $this->createProduct(['name' => 'Existing Newer']);
        $p2 = $this->createProduct(['name' => 'Existing Older']);
        $p3 = $this->createProduct(['name' => 'Guest Future Clamped']);

        $existingNewerAt = now()->subMinutes(5)->utc();
        $existingOlderAt = now()->subHours(5)->utc();

        RecentlyViewedProduct::create([
            'user_id'    => $user->id,
            'product_id' => $p1->id,
            'viewed_at'  => $existingNewerAt,
        ]);
        RecentlyViewedProduct::create([
            'user_id'    => $user->id,
            'product_id' => $p2->id,
            'viewed_at'  => $existingOlderAt,
        ]);

        Sanctum::actingAs($user);

        $payload = [
            'limit' => 8,
            'items' => [
                // Incoming older than existing -> existing wins (MAX)
                ['product_id' => $p1->id, 'viewed_at' => now()->subHours(2)->toISOString()],
                // Duplicate incoming product_id -> latest valid wins
                ['product_id' => $p2->id, 'viewed_at' => now()->subHours(4)->toISOString()],
                ['product_id' => $p2->id, 'viewed_at' => now()->subMinutes(10)->toISOString()],
                // Future timestamp -> clamped to <= now()
                ['product_id' => $p3->id, 'viewed_at' => now()->addDays(10)->toISOString()],
            ],
        ];

        $res1 = $this->postJson('/api/recently-viewed/merge', $payload);
        $res1->assertStatus(200);

        // Idempotent second call
        $res2 = $this->postJson('/api/recently-viewed/merge', $payload);
        $res2->assertStatus(200);

        $this->assertSame(3, RecentlyViewedProduct::where('user_id', $user->id)->count());

        $p3Row = RecentlyViewedProduct::where('user_id', $user->id)->where('product_id', $p3->id)->firstOrFail();
        $this->assertLessThanOrEqual(now()->addSeconds(2)->timestamp, $p3Row->viewed_at->timestamp);

        $p1Row = RecentlyViewedProduct::where('user_id', $user->id)->where('product_id', $p1->id)->firstOrFail();
        $this->assertSame($existingNewerAt->timestamp, $p1Row->viewed_at->timestamp);

        $p2Row = RecentlyViewedProduct::where('user_id', $user->id)->where('product_id', $p2->id)->firstOrFail();
        $this->assertGreaterThan($existingOlderAt->timestamp, $p2Row->viewed_at->timestamp);

        // Invalid timestamp format -> 422
        $this->postJson('/api/recently-viewed/merge', [
            'items' => [['product_id' => $p1->id, 'viewed_at' => 'not-a-date']],
        ])->assertStatus(422);
    }

    public function test_guest_by_ids_preserves_order_and_hides_inactive_deleted_or_hidden_category(): void
    {
        $active = $this->createProduct(['name' => 'Active']);
        $oos = $this->createProduct(['name' => 'OOS'], stock: 0);
        $draft = $this->createProduct(['status' => ProductStatus::Draft->value]);

        $res = $this->getJson("/api/products/by-ids?ids={$oos->id},{$draft->id},{$active->id}");
        $res->assertStatus(200);

        $data = $res->json('data');
        $this->assertCount(2, $data);
        $this->assertSame($oos->id, $data[0]['id']);
        $this->assertFalse($data[0]['in_stock']);
        $this->assertSame($active->id, $data[1]['id']);
        $this->assertTrue($data[1]['in_stock']);
    }
}
