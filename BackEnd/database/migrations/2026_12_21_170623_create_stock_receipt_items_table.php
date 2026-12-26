<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_receipt_items', function (Blueprint $table) {
            $table->id();

            $table->foreignId('stock_receipt_id')
                ->constrained('stock_receipts')
                ->restrictOnDelete();

            $table->foreignId('variant_id')
                ->constrained('product_variants')
                ->restrictOnDelete();

            $table->string('product_name', 200);
            $table->string('sku', 100);
            $table->string('color_name', 50);
            $table->string('size_name', 50);

            $table->unsignedInteger('quantity');
            $table->decimal('unit_cost', 12, 0);

            $table->timestamp('created_at')->useCurrent();

            $table->unique(
                ['stock_receipt_id', 'variant_id'],
                'stock_receipt_variant_unique'
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_receipt_items');
    }
};