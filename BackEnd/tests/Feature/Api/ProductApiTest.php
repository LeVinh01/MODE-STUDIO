<?php

namespace Tests\Feature\Api;

use App\Models\Brand;
use App\Models\Category;
use App\Models\Color;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Size;
use Database\Seeders\BrandSeeder;
use Database\Seeders\CategorySeeder;
use Database\Seeders\ColorSeeder;
use Database\Seeders\ProductSeeder;
use Database\Seeders\RoleSeeder;
use Database\Seeders\SizeSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProductApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Seed đầy đủ lookup + products (12 SP: 11 active, 1 draft)
        $this->seed([
            RoleSeeder::class,
            ColorSeeder::class,
            SizeSeeder::class,
            CategorySeeder::class,
            BrandSeeder::class,
            ProductSeeder::class,
        ]);
    }

    public function test_list_returns_only_active_published_products(): void
    {
        $response = $this->getJson('/api/products');

        $response->assertStatus(200)
                 ->assertJsonStructure([
                     'data' => [
                         '*' => [
                             'id',
                             'name',
                             'slug',
                             'base_price',
                             'compare_at_price',
                             'is_featured',
                             'in_stock',
                             'published_at',
                             'category',
                             'brand',
                             'main_image',
                             'available_colors',
                             'colors' => [
                                 '*' => [
                                     'name',
                                     'hex',
                                     'image_url',
                                 ],
                             ],
                         ],
                     ],
                     'links',
                     'meta' => [
                         'current_page',
                         'per_page',
                         'total',
                     ],
                 ]);

        // Tổng 12 sản phẩm seed, 1 cái draft -> chỉ 11 cái active & published
        $this->assertEquals(11, $response->json('meta.total'));
        $slugs = collect($response->json('data'))->pluck('slug')->all();
        $this->assertNotContains('ao-blazer-nu-len-mong', $slugs);
    }

    public function test_list_returns_at_most_8_distinct_colors_with_image_url(): void
    {
        $response = $this->getJson('/api/products');
        $response->assertStatus(200);

        $firstProduct = $response->json('data.0');
        $this->assertArrayHasKey('colors', $firstProduct);
        $this->assertLessThanOrEqual(8, count($firstProduct['colors']));

        // Every item has name, hex, and nullable image_url
        foreach ($firstProduct['colors'] as $colorItem) {
            $this->assertArrayHasKey('name', $colorItem);
            $this->assertArrayHasKey('hex', $colorItem);
            $this->assertArrayHasKey('image_url', $colorItem);
        }

        // available_colors is preserved for backward compatibility
        $this->assertArrayHasKey('available_colors', $firstProduct);
    }

    public function test_filter_by_category_includes_subcategories(): void
    {
        // category=women gồm SP gán trực tiếp women + jackets-blazers + dresses
        $response = $this->getJson('/api/products?category=women');

        $response->assertStatus(200);
        $total = $response->json('meta.total');
        // Seed có:
        // jackets-blazers: prod-001 (active), prod-007 (active), prod-012 (draft - bị loại) => 2
        // dresses: prod-002 (active) => 1
        // women trực tiếp: prod-005, prod-009 => 2
        // Tổng: 5
        $this->assertEquals(5, $total);
    }

    public function test_filter_by_brand_slug(): void
    {
        $response = $this->getJson('/api/products?brand=heritage-craft');

        $response->assertStatus(200);
        $this->assertGreaterThan(0, $response->json('meta.total'));
        foreach ($response->json('data') as $item) {
            $this->assertEquals('heritage-craft', $item['brand']['slug']);
        }
    }

    public function test_filter_by_color_ids(): void
    {
        // Màu "Kem Sữa"
        $color = Color::where('name', 'Kem Sữa')->firstOrFail();
        $response = $this->getJson("/api/products?color={$color->id}");

        $response->assertStatus(200);
        $this->assertGreaterThan(0, $response->json('meta.total'));
        foreach ($response->json('data') as $item) {
            $colorIds = collect($item['available_colors'])->pluck('id')->all();
            $this->assertContains($color->id, $colorIds);
        }
    }

    public function test_filter_by_size_ids(): void
    {
        // Size "XL"
        $size = Size::where('name', 'XL')->firstOrFail();
        $response = $this->getJson("/api/products?size={$size->id}");

        $response->assertStatus(200);
        $this->assertGreaterThan(0, $response->json('meta.total'));
    }

    public function test_filter_by_price_range(): void
    {
        $response = $this->getJson('/api/products?min_price=2000000&max_price=4000000');

        $response->assertStatus(200);
        $this->assertGreaterThan(0, $response->json('meta.total'));
        foreach ($response->json('data') as $item) {
            $this->assertGreaterThanOrEqual(2000000, $item['base_price']);
            $this->assertLessThanOrEqual(4000000, $item['base_price']);
        }
    }

    public function test_filter_by_gender(): void
    {
        $response = $this->getJson('/api/products?gender=men');

        $response->assertStatus(200);
        $this->assertEquals(3, $response->json('meta.total')); // prod-003, prod-004, prod-010
    }

    public function test_search_by_q_returns_matching_products(): void
    {
        $response = $this->getJson('/api/products?q=Cashmere');

        $response->assertStatus(200);
        $this->assertEquals(1, $response->json('meta.total'));
        $this->assertEquals('ao-blazer-len-cashmere-may-do', $response->json('data.0.slug'));
    }

    public function test_search_q_escapes_like_wildcards(): void
    {
        // Tìm q=% phải trả về 0 kết quả vì không có sản phẩm nào tên chứa ký tự '%'
        $responsePercent = $this->getJson('/api/products?q=%');
        $responsePercent->assertStatus(200);
        $this->assertEquals(0, $responsePercent->json('meta.total'));

        // Tìm q=_ phải trả về 0 kết quả vì không có sản phẩm nào tên chứa ký tự '_'
        // (nếu không escape thì _ khớp mọi ký tự đơn và sẽ trả về tất cả 11 sản phẩm)
        $responseUnderscore = $this->getJson('/api/products?q=_');
        $responseUnderscore->assertStatus(200);
        $this->assertEquals(0, $responseUnderscore->json('meta.total'));

        // Tìm q=! phải trả về 0 kết quả vì không có sản phẩm nào tên chứa ký tự escape '!'
        $responseExclamation = $this->getJson('/api/products?q=!');
        $responseExclamation->assertStatus(200);
        $this->assertEquals(0, $responseExclamation->json('meta.total'));
    }

    public function test_filter_by_featured(): void
    {
        $response = $this->getJson('/api/products?featured=1');

        $response->assertStatus(200);
        // Seed có 3 sản phẩm featured (prod-001, prod-002, prod-007)
        $this->assertEquals(3, $response->json('meta.total'));
        foreach ($response->json('data') as $item) {
            $this->assertTrue($item['is_featured']);
        }
    }

    public function test_sort_price_asc_and_desc(): void
    {
        // Tăng dần
        $ascRes = $this->getJson('/api/products?sort=price_asc');
        $ascRes->assertStatus(200);
        $ascPrices = collect($ascRes->json('data'))->pluck('base_price')->all();
        $sortedAsc = $ascPrices;
        sort($sortedAsc);
        $this->assertEquals($sortedAsc, $ascPrices);

        // Giảm dần
        $descRes = $this->getJson('/api/products?sort=price_desc');
        $descRes->assertStatus(200);
        $descPrices = collect($descRes->json('data'))->pluck('base_price')->all();
        $sortedDesc = $descPrices;
        rsort($sortedDesc);
        $this->assertEquals($sortedDesc, $descPrices);
    }

    public function test_sort_best_selling_orders_items_count_in_last_90_days(): void
    {
        $role = \App\Models\Role::where('name', 'customer')->first();
        $customer = \App\Models\User::create([
            'role_id'   => $role->id,
            'full_name' => 'Khách Mua Hàng',
            'email'     => 'buyer_' . uniqid() . '@example.com',
            'phone'     => '0901234567',
            'password'  => \Illuminate\Support\Facades\Hash::make('Password@123'),
            'status'    => \App\Enums\UserStatus::Active,
        ]);

        $products = \App\Models\Product::where('status', \App\Enums\ProductStatus::Active)->limit(4)->get();
        $pA = $products[0];
        $pB = $products[1];
        $pCancelled = $products[2];
        $pOld = $products[3];

        $vA = $pA->variants()->first();
        $vB = $pB->variants()->first();
        $vC = $pCancelled->variants()->first();
        $vD = $pOld->variants()->first();

        // 1. Đơn 1: Đã giao 30 ngày trước, SP A mua 10 cái
        $o1 = \App\Models\Order::create([
            'order_code'       => 'ORD-BEST-1',
            'user_id'          => $customer->id,
            'status'           => \App\Enums\OrderStatus::Delivered,
            'payment_method'   => \App\Enums\PaymentMethod::Cod,
            'payment_status'   => \App\Enums\PaymentStatus::Paid,
            'recipient_name'   => 'Test',
            'recipient_phone'  => '0901234567',
            'shipping_address' => 'Hà Nội',
            'subtotal'         => 1000000,
            'shipping_fee'     => 0,
            'total_amount'     => 1000000,
        ]);
        \Illuminate\Support\Facades\DB::table('orders')->where('id', $o1->id)->update(['created_at' => now()->subDays(30)]);
        \App\Models\OrderItem::create([
            'order_id'     => $o1->id,
            'product_id'   => $pA->id,
            'variant_id'   => $vA->id,
            'product_name' => $pA->name,
            'sku'          => $vA->sku,
            'color_name'   => 'Đen',
            'size_name'    => 'M',
            'unit_price'   => 100000,
            'quantity'     => 10,
            'line_total'   => 1000000,
        ]);

        // 2. Đơn 2: Đang giao 10 ngày trước, SP B mua 3 cái
        $o2 = \App\Models\Order::create([
            'order_code'       => 'ORD-BEST-2',
            'user_id'          => $customer->id,
            'status'           => \App\Enums\OrderStatus::Shipping,
            'payment_method'   => \App\Enums\PaymentMethod::Cod,
            'payment_status'   => \App\Enums\PaymentStatus::Unpaid,
            'recipient_name'   => 'Test',
            'recipient_phone'  => '0901234567',
            'shipping_address' => 'Hà Nội',
            'subtotal'         => 300000,
            'shipping_fee'     => 0,
            'total_amount'     => 300000,
        ]);
        \Illuminate\Support\Facades\DB::table('orders')->where('id', $o2->id)->update(['created_at' => now()->subDays(10)]);
        \App\Models\OrderItem::create([
            'order_id'     => $o2->id,
            'product_id'   => $pB->id,
            'variant_id'   => $vB->id,
            'product_name' => $pB->name,
            'sku'          => $vB->sku,
            'color_name'   => 'Đen',
            'size_name'    => 'M',
            'unit_price'   => 100000,
            'quantity'     => 3,
            'line_total'   => 300000,
        ]);

        // 3. Đơn 3: HỦY 5 ngày trước, SP C mua 50 cái -> KHÔNG TÍNH vì đơn hủy
        $o3 = \App\Models\Order::create([
            'order_code'       => 'ORD-BEST-3',
            'user_id'          => $customer->id,
            'status'           => \App\Enums\OrderStatus::Cancelled,
            'payment_method'   => \App\Enums\PaymentMethod::Cod,
            'payment_status'   => \App\Enums\PaymentStatus::Unpaid,
            'recipient_name'   => 'Test',
            'recipient_phone'  => '0901234567',
            'shipping_address' => 'Hà Nội',
            'subtotal'         => 5000000,
            'shipping_fee'     => 0,
            'total_amount'     => 5000000,
        ]);
        \Illuminate\Support\Facades\DB::table('orders')->where('id', $o3->id)->update(['created_at' => now()->subDays(5)]);
        \App\Models\OrderItem::create([
            'order_id'     => $o3->id,
            'product_id'   => $pCancelled->id,
            'variant_id'   => $vC->id,
            'product_name' => $pCancelled->name,
            'sku'          => $vC->sku,
            'color_name'   => 'Đen',
            'size_name'    => 'M',
            'unit_price'   => 100000,
            'quantity'     => 50,
            'line_total'   => 5000000,
        ]);

        // 4. Đơn 4: Đã giao 120 ngày trước (> 90 ngày), SP D mua 100 cái -> KHÔNG TÍNH vì quá 90 ngày
        $o4 = \App\Models\Order::create([
            'order_code'       => 'ORD-BEST-4',
            'user_id'          => $customer->id,
            'status'           => \App\Enums\OrderStatus::Delivered,
            'payment_method'   => \App\Enums\PaymentMethod::Cod,
            'payment_status'   => \App\Enums\PaymentStatus::Paid,
            'recipient_name'   => 'Test',
            'recipient_phone'  => '0901234567',
            'shipping_address' => 'Hà Nội',
            'subtotal'         => 10000000,
            'shipping_fee'     => 0,
            'total_amount'     => 10000000,
        ]);
        \Illuminate\Support\Facades\DB::table('orders')->where('id', $o4->id)->update(['created_at' => now()->subDays(120)]);
        \App\Models\OrderItem::create([
            'order_id'     => $o4->id,
            'product_id'   => $pOld->id,
            'variant_id'   => $vD->id,
            'product_name' => $pOld->name,
            'sku'          => $vD->sku,
            'color_name'   => 'Đen',
            'size_name'    => 'M',
            'unit_price'   => 100000,
            'quantity'     => 100,
            'line_total'   => 10000000,
        ]);

        $res = $this->getJson('/api/products?sort=best_selling')->assertStatus(200);
        $data = $res->json('data');

        // SP A (10 cái) phải đứng đầu, SP B (3 cái) đứng thứ 2
        $this->assertSame($pA->id, $data[0]['id']);
        $this->assertSame($pB->id, $data[1]['id']);
    }

    public function test_pagination_across_pages_has_no_duplicates_or_omissions(): void
    {
        // 11 active sản phẩm, per_page=4 => page 1 (4), page 2 (4), page 3 (3)
        $page1 = $this->getJson('/api/products?per_page=4&page=1')->json('data');
        $page2 = $this->getJson('/api/products?per_page=4&page=2')->json('data');
        $page3 = $this->getJson('/api/products?per_page=4&page=3')->json('data');

        $ids1 = collect($page1)->pluck('id');
        $ids2 = collect($page2)->pluck('id');
        $ids3 = collect($page3)->pluck('id');

        $allIds = $ids1->concat($ids2)->concat($ids3);

        $this->assertCount(11, $allIds);
        $this->assertCount(11, $allIds->unique(), 'Không được trùng lặp id giữa các trang');
    }

    public function test_validation_returns_422_on_invalid_parameters(): void
    {
        // per_page > 48
        $this->getJson('/api/products?per_page=100')->assertStatus(422);

        // sort không hợp lệ
        $this->getJson('/api/products?sort=invalid')->assertStatus(422);

        // gender không hợp lệ
        $this->getJson('/api/products?gender=alien')->assertStatus(422);

        // max_price < min_price
        $this->getJson('/api/products?min_price=500&max_price=100')->assertStatus(422);

        // color_ids chứa phần tử không phải số nguyên
        $this->getJson('/api/products?color=abc,12')->assertStatus(422);
    }

    public function test_detail_returns_active_product_with_variants_and_images(): void
    {
        $response = $this->getJson('/api/products/ao-blazer-len-cashmere-may-do');

        $response->assertStatus(200)
                 ->assertJsonStructure([
                     'data' => [
                         'id',
                         'name',
                         'slug',
                         'description',
                         'material',
                         'gender',
                         'base_price',
                         'compare_at_price',
                         'is_featured',
                         'in_stock',
                         'published_at',
                         'category',
                         'brand',
                         'images' => [
                             '*' => ['id', 'url', 'alt_text', 'is_main', 'sort_order', 'color_id'],
                         ],
                         'variants' => [
                             '*' => ['id', 'sku', 'stock_quantity', 'is_active', 'color', 'size'],
                         ],
                     ],
                 ]);

        $this->assertTrue($response->json('data.in_stock'));
    }

    public function test_detail_returns_404_for_draft_or_nonexistent_product(): void
    {
        // Slug của sản phẩm draft (prod-012)
        $this->getJson('/api/products/ao-blazer-nu-len-mong')->assertStatus(404);

        // Slug hoàn toàn không tồn tại
        $this->getJson('/api/products/san-pham-khong-ton-tai')->assertStatus(404);
    }

    public function test_in_stock_field_is_false_when_all_variants_out_of_stock(): void
    {
        // Thắt lưng da thật (prod-008) có stock=0 ở tất cả variant
        $detailRes = $this->getJson('/api/products/that-lung-da-that-mat-khoa-kim-loai-duc');
        $detailRes->assertStatus(200);
        $this->assertFalse($detailRes->json('data.in_stock'));

        // Kiểm tra cả trên list
        $listRes = $this->getJson('/api/products?q=Thắt Lưng');
        $listRes->assertStatus(200);
        $belt = collect($listRes->json('data'))->firstWhere('slug', 'that-lung-da-that-mat-khoa-kim-loai-duc');
        $this->assertNotNull($belt);
        $this->assertFalse($belt['in_stock']);
    }

    public function test_search_by_product_name_exact_and_partial(): void
    {
        // 1. Khớp từ khóa đầy đủ (exact word)
        $response = $this->getJson('/api/products?search=blazer');
        $response->assertStatus(200);

        $this->assertGreaterThan(0, $response->json('meta.total'));
        foreach ($response->json('data') as $item) {
            $product = Product::with(['brand', 'category'])->findOrFail($item['id']);
            $matched = str_contains(mb_strtolower($product->name), 'blazer')
                || str_contains(mb_strtolower($product->slug), 'blazer')
                || str_contains(mb_strtolower((string) $product->description), 'blazer')
                || str_contains(mb_strtolower((string) $product->material), 'blazer')
                || ($product->brand && str_contains(mb_strtolower($product->brand->name), 'blazer'))
                || ($product->category && str_contains(mb_strtolower($product->category->name), 'blazer'));

            $this->assertTrue($matched, "Sản phẩm {$product->name} (id: {$product->id}) phải khớp với từ khóa blazer ở ít nhất một cột tìm kiếm");
        }

        // 2. Khớp một phần (partial word: 'blaze' khớp 'blazer')
        $resPartial = $this->getJson('/api/products?search=blaze');
        $resPartial->assertStatus(200);
        $this->assertGreaterThan(0, $resPartial->json('meta.total'));
        $slugsPartial = collect($resPartial->json('data'))->pluck('slug')->all();
        $this->assertContains('ao-blazer-len-cashmere-may-do', $slugsPartial);
    }

    public function test_search_case_insensitive(): void
    {
        $resLower = $this->getJson('/api/products?search=blazer');
        $resUpper = $this->getJson('/api/products?search=BLAZER');

        $resLower->assertStatus(200);
        $resUpper->assertStatus(200);

        $this->assertEquals($resLower->json('meta.total'), $resUpper->json('meta.total'));
    }

    public function test_search_expansion_d_to_dd_finds_dam_and_keeps_real_d(): void
    {
        if (\DB::connection()->getDriverName() === 'sqlite') {
            $this->markTestSkipped('SQLite không hỗ trợ collation utf8mb4_unicode_ci và không hỗ trợ case-folding/bỏ dấu tiếng Việt (đ/Đ/ầ). Vui lòng chạy trên MySQL qua group mysql trong ProductSearchMysqlTest.');
        }

        // 1. "dam" mở rộng sang "đam" để tìm thấy "Đầm Suông Lụa Tơ Tằm Thượng Hạng"
        $resDam = $this->getJson('/api/products?search=dam');
        $resDam->assertStatus(200);
        $slugs = collect($resDam->json('data'))->pluck('slug')->all();
        $this->assertContains('dam-suong-lua-to-tam-thuong-hang', $slugs);

        // 2. "denim" có chữ 'd' thật vẫn tìm kiếm bình thường không bị lỗi
        $resDenim = $this->getJson('/api/products?search=denim');
        $resDenim->assertStatus(200);

        // 3. Không thay ngược đ -> d
        $resDdam = $this->getJson('/api/products?search=đầm');
        $resDdam->assertStatus(200);
        $slugsDdam = collect($resDdam->json('data'))->pluck('slug')->all();
        $this->assertContains('dam-suong-lua-to-tam-thuong-hang', $slugsDdam);
    }

    public function test_search_multiple_words_all_must_match(): void
    {
        // "blazer cashmere" -> khớp các sản phẩm chứa cả 2 từ khóa trong tên
        $response = $this->getJson('/api/products?search=blazer+cashmere');
        $response->assertStatus(200);
        $this->assertGreaterThanOrEqual(1, $response->json('meta.total'));

        // "blazer that-lung" -> 2 từ khóa hoàn toàn không cùng xuất hiện trong bất kỳ sản phẩm nào
        // (blazer chỉ có ở nhóm áo/quần, that-lung chỉ có ở thắt lưng da)
        $resNone = $this->getJson('/api/products?search=blazer+that-lung');
        $resNone->assertStatus(200);
        $this->assertEquals(0, $resNone->json('meta.total'));
    }

    public function test_search_wildcard_characters_escaped(): void
    {
        // Ký tự % và _ không được hoạt động như wildcard
        $resPercent = $this->getJson('/api/products?search=100%');
        $resPercent->assertStatus(200);

        $resUnderscore = $this->getJson('/api/products?search=_');
        $resUnderscore->assertStatus(200);
        // Không bung ra toàn bộ 11 sản phẩm như wildcard '%'
        $this->assertNotEquals(11, $resUnderscore->json('meta.total'));
    }

    public function test_search_does_not_match_brand_category_material(): void
    {
        // 1. Tìm theo tên thương hiệu "Heritage Craft" (không có chữ Heritage trong tên sản phẩm) -> Không khớp
        $resBrand = $this->getJson('/api/products?search=Heritage');
        $resBrand->assertStatus(200);
        $this->assertEquals(0, $resBrand->json('meta.total'));

        // 2. Tìm theo từ khóa chỉ có trong mô tả/chất liệu nhưng không có trong tên -> Không khớp
        $product = Product::where('status', \App\Enums\ProductStatus::Active)
            ->whereNotNull('description')
            ->first();
        if ($product) {
            $token = 'DOCNHAT' . uniqid();
            $product->update(['description' => "Mô tả chứa {$token}"]);
            $resDesc = $this->getJson("/api/products?search={$token}");
            $resDesc->assertStatus(200);
            $this->assertEquals(0, $resDesc->json('meta.total'));
        }
    }

    /*
    |--------------------------------------------------------------------------
    | SUGGESTIONS API (GET /api/products/suggestions?q=...)
    |--------------------------------------------------------------------------
    */

    public function test_suggestions_requires_q_with_min_length_2(): void
    {
        // Thiếu param q
        $this->getJson('/api/products/suggestions')
            ->assertStatus(422)
            ->assertJsonValidationErrors(['q']);

        // q rỗng
        $this->getJson('/api/products/suggestions?q=')
            ->assertStatus(422)
            ->assertJsonValidationErrors(['q']);

        // q chỉ có 1 ký tự
        $this->getJson('/api/products/suggestions?q=a')
            ->assertStatus(422)
            ->assertJsonValidationErrors(['q']);
    }

    public function test_suggestions_returns_max_6_items_with_contract(): void
    {
        $response = $this->getJson('/api/products/suggestions?q=Blazer');
        $response->assertStatus(200)
            ->assertJsonStructure([
                'data' => [
                    '*' => ['id', 'name', 'slug', 'thumbnail', 'price'],
                ],
            ]);

        $items = $response->json('data');
        $this->assertLessThanOrEqual(6, count($items));
        $this->assertGreaterThan(0, count($items));

        foreach ($items as $item) {
            $this->assertIsInt($item['id']);
            $this->assertIsString($item['name']);
            $this->assertIsString($item['slug']);
            $this->assertIsInt($item['price']);
            $this->assertStringContainsStringIgnoringCase('Blazer', $item['name']);
        }
    }

    public function test_suggestions_escapes_like_wildcards(): void
    {
        // Ký tự % và _ được escape an toàn
        $resPercent = $this->getJson('/api/products/suggestions?q=%25%25');
        $resPercent->assertStatus(200);
        $this->assertCount(0, $resPercent->json('data'));

        $resUnderscore = $this->getJson('/api/products/suggestions?q=__');
        $resUnderscore->assertStatus(200);
        $this->assertCount(0, $resUnderscore->json('data'));
    }

    public function test_suggestions_excludes_draft_and_archived_and_deleted_products(): void
    {
        // prod-012 là draft "Áo Blazer Nữ Len Mỏng Dáng Rộng"
        $response = $this->getJson('/api/products/suggestions?q=Mỏng');
        $response->assertStatus(200);
        $slugs = collect($response->json('data'))->pluck('slug')->all();
        $this->assertNotContains('ao-blazer-nu-len-mong', $slugs);
    }

    public function test_suggestions_does_not_match_description_or_brand(): void
    {
        $res = $this->getJson('/api/products/suggestions?q=Heritage');
        $res->assertStatus(200);
        $this->assertCount(0, $res->json('data'));
    }

    public function test_search_combined_with_category_and_price_filters(): void
    {
        $response = $this->getJson('/api/products?search=blazer&category=jackets-blazers&min_price=1000000');
        $response->assertStatus(200);

        foreach ($response->json('data') as $item) {
            $this->assertGreaterThanOrEqual(1000000, $item['base_price']);
            $this->assertEquals('jackets-blazers', $item['category']['slug']);
        }
    }

    public function test_search_does_not_reveal_draft_or_archived_or_deleted_products(): void
    {
        // prod-012 là draft có tên "Áo Blazer Nữ Len Mỏng Dáng Rộng"
        $response = $this->getJson('/api/products?search=Len+M%E1%BB%8Fng');
        $response->assertStatus(200);
        $slugs = collect($response->json('data'))->pluck('slug')->all();
        $this->assertNotContains('ao-blazer-nu-len-mong', $slugs);
    }

    public function test_search_empty_string_returns_all_active_products(): void
    {
        $response = $this->getJson('/api/products?search=');
        $response->assertStatus(200);
        $this->assertEquals(11, $response->json('meta.total'));
    }

    public function test_search_sort_priority_by_name_when_no_custom_sort(): void
    {
        // Tìm "blazer" không sort: sản phẩm có chữ blazer trong tên xếp trước
        $response = $this->getJson('/api/products?search=blazer');
        $response->assertStatus(200);
        $items = $response->json('data');
        if (count($items) >= 2) {
            $first = $items[0];
            $this->assertStringContainsStringIgnoringCase('blazer', $first['name']);
        }

        // Khi có sort riêng (price_asc): sắp xếp theo giá
        $resPrice = $this->getJson('/api/products?search=blazer&sort=price_asc');
        $resPrice->assertStatus(200);
        $priceItems = $resPrice->json('data');
        if (count($priceItems) >= 2) {
            $this->assertLessThanOrEqual($priceItems[1]['base_price'], $priceItems[0]['base_price']);
        }
    }

    public function test_search_validation_fails_over_150_characters(): void
    {
        $longTerm = str_repeat('a', 151);
        $response = $this->getJson("/api/products?search={$longTerm}");
        $response->assertStatus(422)
                 ->assertJsonValidationErrors(['search']);
    }

    public function test_product_images_follow_deterministic_ordering_is_main_sort_order_id(): void
    {
        $category = Category::where('slug', 'dresses')->firstOrFail();
        $colorA = Color::firstOrFail();
        $colorB = Color::where('id', '!=', $colorA->id)->firstOrFail();
        $size = Size::firstOrFail();

        $product = Product::create([
            'category_id'  => $category->id,
            'name'         => 'Váy Deterministic Image Test',
            'slug'         => 'vay-deterministic-image-test',
            'base_price'   => 990000,
            'gender'       => 'women',
            'status'       => 'active',
            'published_at' => now()->subDay(),
        ]);

        ProductVariant::create([
            'product_id'     => $product->id,
            'color_id'       => $colorA->id,
            'size_id'        => $size->id,
            'sku'            => 'DET-A-S',
            'stock_quantity' => 5,
            'is_active'      => true,
        ]);
        ProductVariant::create([
            'product_id'     => $product->id,
            'color_id'       => $colorB->id,
            'size_id'        => $size->id,
            'sku'            => 'DET-B-S',
            'stock_quantity' => 5,
            'is_active'      => true,
        ]);

        // Color A: non-main with lower sort_order vs is_main with higher sort_order
        $imgA1 = $product->images()->create([
            'color_id'   => $colorA->id,
            'image_url'  => 'https://example.com/a-secondary.jpg',
            'is_main'    => false,
            'sort_order' => 0,
        ]);
        $imgA2 = $product->images()->create([
            'color_id'   => $colorA->id,
            'image_url'  => 'https://example.com/a-main.jpg',
            'is_main'    => true,
            'sort_order' => 5,
        ]);
        // Color B: no is_main -> lowest sort_order then lowest id
        $imgB1 = $product->images()->create([
            'color_id'   => $colorB->id,
            'image_url'  => 'https://example.com/b-second.jpg',
            'is_main'    => false,
            'sort_order' => 2,
        ]);
        $imgB2 = $product->images()->create([
            'color_id'   => $colorB->id,
            'image_url'  => 'https://example.com/b-first.jpg',
            'is_main'    => false,
            'sort_order' => 1,
        ]);
        $imgB3 = $product->images()->create([
            'color_id'   => $colorB->id,
            'image_url'  => 'https://example.com/b-tie-later.jpg',
            'is_main'    => false,
            'sort_order' => 1,
        ]);

        $product->assignCoverImage($imgA2->id);

        // Detail endpoint: is_main=true first, then sort_order ASC, then id ASC
        $detailRes = $this->getJson("/api/products/{$product->slug}");
        $detailRes->assertStatus(200);
        $this->assertSame($imgA2->id, $detailRes->json('data.main_image.id'));
        $this->assertSame(
            [$imgA2->id, $imgA1->id, $imgB2->id, $imgB3->id, $imgB1->id],
            collect($detailRes->json('data.images'))->pluck('id')->all(),
        );

        // List endpoint: main_image uses cover_image_id, colors[] uses deterministic first per color
        $listRes = $this->getJson('/api/products?search=Deterministic');
        $listRes->assertStatus(200);
        $item = collect($listRes->json('data'))->firstWhere('id', $product->id);
        $this->assertSame('https://example.com/a-main.jpg', $item['main_image']['url']);

        $colorMap = collect($item['colors'])->keyBy('name');
        $this->assertSame('https://example.com/a-main.jpg', $colorMap[$colorA->name]['image_url']);
        $this->assertSame('https://example.com/b-first.jpg', $colorMap[$colorB->name]['image_url']);
    }

    public function test_product_without_images_returns_null_cover_and_empty_images(): void
    {
        $category = Category::where('slug', 'dresses')->firstOrFail();
        $color = Color::firstOrFail();
        $size = Size::firstOrFail();

        $product = Product::create([
            'category_id'  => $category->id,
            'name'         => 'Áo Không Ảnh Test',
            'slug'         => 'ao-khong-anh-test',
            'base_price'   => 500000,
            'gender'       => 'women',
            'status'       => 'active',
            'published_at' => now()->subDay(),
        ]);

        ProductVariant::create([
            'product_id'     => $product->id,
            'color_id'       => $color->id,
            'size_id'        => $size->id,
            'sku'            => 'NOIMG-1',
            'stock_quantity' => 3,
            'is_active'      => true,
        ]);

        $detailRes = $this->getJson("/api/products/{$product->slug}");
        $detailRes->assertStatus(200);
        $this->assertNull($detailRes->json('data.main_image'));
        $this->assertSame([], $detailRes->json('data.images'));

        $listRes = $this->getJson('/api/products?search=Không+Ảnh');
        $listRes->assertStatus(200);
        $item = collect($listRes->json('data'))->firstWhere('id', $product->id);
        $this->assertNull($item['main_image']);
    }

    public function test_migration_backfill_assigns_expected_cover_image_id_for_all_product_cases(): void
    {
        $category = Category::where('slug', 'dresses')->firstOrFail();
        $colorA = Color::firstOrFail();
        $colorB = Color::where('id', '!=', $colorA->id)->firstOrFail();

        // 1. Product with only color-specific images (is_main=true on sort_order=5 beats is_main=false on sort_order=0)
        $pOnlyColor = Product::create([
            'category_id' => $category->id,
            'name'        => 'Backfill Only Color',
            'slug'        => 'backfill-only-color',
            'base_price'  => 400000,
            'gender'      => 'women',
            'status'      => 'draft',
        ]);
        $pOnlyColor->images()->create([
            'color_id'   => $colorA->id,
            'image_url'  => 'https://example.com/only-color-nonmain.jpg',
            'is_main'    => false,
            'sort_order' => 0,
        ]);
        $expectedColorCover = $pOnlyColor->images()->create([
            'color_id'   => $colorB->id,
            'image_url'  => 'https://example.com/only-color-main.jpg',
            'is_main'    => true,
            'sort_order' => 5,
        ]);

        // 2. Product with a color_id = NULL image (must be preferred over color-specific is_main)
        $pNullColor = Product::create([
            'category_id' => $category->id,
            'name'        => 'Backfill Null Color',
            'slug'        => 'backfill-null-color',
            'base_price'  => 450000,
            'gender'      => 'women',
            'status'      => 'draft',
        ]);
        $pNullColor->images()->create([
            'color_id'   => $colorA->id,
            'image_url'  => 'https://example.com/null-test-color-main.jpg',
            'is_main'    => true,
            'sort_order' => 0,
        ]);
        $expectedNullCover = $pNullColor->images()->create([
            'color_id'   => null,
            'image_url'  => 'https://example.com/null-test-general.jpg',
            'is_main'    => false,
            'sort_order' => 3,
        ]);

        // 3. Product without images
        $pNoImages = Product::create([
            'category_id' => $category->id,
            'name'        => 'Backfill No Images',
            'slug'        => 'backfill-no-images',
            'base_price'  => 350000,
            'gender'      => 'women',
            'status'      => 'draft',
        ]);

        // Execute the migration's backfill logic on SQLite :memory:
        $migration = require database_path('migrations/2026_12_02_000001_add_cover_image_id_to_products_table.php');
        $migration->backfillCoverImages();

        $this->assertSame($expectedColorCover->id, $pOnlyColor->fresh()->cover_image_id);
        $this->assertSame($expectedNullCover->id, $pNullColor->fresh()->cover_image_id);
        $this->assertNull($pNoImages->fresh()->cover_image_id);
    }

    public function test_is_main_takes_precedence_over_sort_order_for_product_cover(): void
    {
        $category = Category::where('slug', 'dresses')->firstOrFail();
        $color = Color::firstOrFail();

        $product = Product::create([
            'category_id' => $category->id,
            'name'        => 'Cover Precedence Test',
            'slug'        => 'cover-precedence-test',
            'base_price'  => 600000,
            'gender'      => 'women',
            'status'      => 'draft',
        ]);

        $product->images()->create([
            'color_id'   => $color->id,
            'image_url'  => 'https://example.com/low-sort-nonmain.jpg',
            'is_main'    => false,
            'sort_order' => 0,
        ]);
        $mainHigherSort = $product->images()->create([
            'color_id'   => $color->id,
            'image_url'  => 'https://example.com/high-sort-main.jpg',
            'is_main'    => true,
            'sort_order' => 99,
        ]);

        $product->load(['coverImage', 'mainImage', 'images']);
        $resolved = $product->resolveCoverImage();

        $this->assertNotNull($resolved);
        $this->assertSame($mainHigherSort->id, $resolved->id);
        $this->assertSame($mainHigherSort->id, $product->mainImage?->id);
    }
}
