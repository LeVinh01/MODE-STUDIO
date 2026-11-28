<?php

namespace Tests\Feature\Api;

use App\Models\Category;
use Database\Seeders\BrandSeeder;
use Database\Seeders\CategorySeeder;
use Database\Seeders\ColorSeeder;
use Database\Seeders\ProductSeeder;
use Database\Seeders\RoleSeeder;
use Database\Seeders\SizeSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CategoryApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Seed theo đúng danh sách được duyệt (không gọi UserSeeder)
        $this->seed([
            RoleSeeder::class,
            ColorSeeder::class,
            SizeSeeder::class,
            CategorySeeder::class,
            BrandSeeder::class,
            ProductSeeder::class,
        ]);
    }

    public function test_returns_all_active_root_categories_with_children(): void
    {
        $response = $this->getJson('/api/categories');

        $response->assertStatus(200)
                 ->assertJsonStructure([
                     'data' => [
                         '*' => [
                             'id',
                             'name',
                             'slug',
                             'description',
                             'image_url',
                             'sort_order',
                             'children',
                         ],
                     ],
                 ]);

        // 3 root categories: women, men, accessories
        $data = $response->json('data');
        $this->assertCount(3, $data);

        $women = collect($data)->firstWhere('slug', 'women');
        $this->assertNotNull($women);
        $this->assertCount(9, $women['children']); // 2 gốc + 7 loại trang phục mới

        $men = collect($data)->firstWhere('slug', 'men');
        $this->assertNotNull($men);
        $this->assertCount(8, $men['children']); // 8 loại trang phục nam

        $accessories = collect($data)->firstWhere('slug', 'accessories');
        $this->assertNotNull($accessories);
        $this->assertCount(2, $accessories['children']); // bags, belts
    }

    public function test_inactive_categories_are_excluded(): void
    {
        // Ẩn 1 danh mục con
        Category::where('slug', 'dresses')->update(['is_active' => false]);

        $response = $this->getJson('/api/categories');
        $response->assertStatus(200);

        $women = collect($response->json('data'))->firstWhere('slug', 'women');
        $this->assertCount(8, $women['children']);
        $this->assertFalse(collect($women['children'])->pluck('slug')->contains('dresses'));

        // Ẩn 1 danh mục gốc
        Category::where('slug', 'men')->update(['is_active' => false]);

        $response2 = $this->getJson('/api/categories');
        $this->assertCount(2, $response2->json('data'));
        $this->assertNull(collect($response2->json('data'))->firstWhere('slug', 'men'));
    }

    public function test_returns_category_image_url_and_zero_product_categories(): void
    {
        Category::where('slug', 'dresses')->update(['image_url' => '/storage/categories/dresses.webp']);

        $response = $this->getJson('/api/categories');
        $response->assertStatus(200);

        $women = collect($response->json('data'))->firstWhere('slug', 'women');
        $dresses = collect($women['children'])->firstWhere('slug', 'dresses');
        $coats = collect($women['children'])->firstWhere('slug', 'women-coats');

        $this->assertNotNull($dresses);
        $this->assertStringEndsWith('/storage/categories/dresses.webp', $dresses['image_url']);
        $this->assertEquals(0, $coats['products_count']);
        $this->assertNull($coats['image_url']);
    }
}
