<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('stock_adjustments', 'updated_at')) {
            Schema::table('stock_adjustments', function (Blueprint $table) {
                $table->dropColumn('updated_at');
            });
        }
    }

    public function down(): void
    {
        if (!Schema::hasColumn('stock_adjustments', 'updated_at')) {
            Schema::table('stock_adjustments', function (Blueprint $table) {
                $table->timestamp('updated_at')->nullable();
            });
        }
    }
};