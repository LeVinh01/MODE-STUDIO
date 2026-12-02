<?php

use App\Models\Product;
use App\Models\ProductImage;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->foreignId('cover_image_id')
                ->nullable()
                ->after('brand_id')
                ->constrained('product_images')
                ->nullOnDelete();
        });

        $this->backfillCoverImages();
    }

    public function backfillCoverImages(): void
    {
        // Deterministic backfill for existing products:
        // Prefer product-level image (color_id IS NULL), then is_main DESC, sort_order ASC, id ASC
        Product::withTrashed()
            ->select('id')
            ->chunkById(100, function ($products): void {
                foreach ($products as $product) {
                    $bestImageId = ProductImage::where('product_id', $product->id)
                        ->orderByRaw('CASE WHEN color_id IS NULL THEN 0 ELSE 1 END ASC')
                        ->orderByDesc('is_main')
                        ->orderBy('sort_order', 'asc')
                        ->orderBy('id', 'asc')
                        ->value('id');

                    if ($bestImageId !== null) {
                        Product::withTrashed()
                            ->where('id', $product->id)
                            ->update(['cover_image_id' => $bestImageId]);
                    }
                }
            });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->dropConstrainedForeignId('cover_image_id');
        });
    }
};
