<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('brands', 'logo_url')) {
            Schema::table('brands', function (Blueprint $table) {
                $table->dropColumn('logo_url');
            });
        }
    }

    public function down(): void
    {
        if (!Schema::hasColumn('brands', 'logo_url')) {
            Schema::table('brands', function (Blueprint $table) {
                $table->string('logo_url', 500)->nullable();
            });
        }
    }
};